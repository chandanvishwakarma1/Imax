import type {
  ImaxDirectStream,
  ImaxProviderStatus,
  ImaxStreamBundle,
  ImaxSubtitleTrack,
} from '@/api/anilist';
import {
  buildExpectedAliases,
  scoreCandidateTitlesAgainstAliases,
  slugToReadableTitle,
  StreamVerificationSourceMeta,
} from '@/utils/streamVerification';
import { normalizeSubtitleTracks } from '@/utils/subtitleTracks';

const MIRURO_BASE = 'https://miruro.cx';
const ANIVEXA_BASE = 'https://anivexa-api-navy.vercel.app';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';

function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 6000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...options, signal: controller.signal }).finally(() =>
    clearTimeout(timer)
  );
}

function extractBalancedBlock(
  source: string,
  marker: string,
  openChar: string,
  closeChar: string
): string | null {
  const startIdx = source.indexOf(marker);
  if (startIdx === -1) return null;
  const openIdx = source.indexOf(openChar, startIdx);
  if (openIdx === -1) return null;

  let depth = 0;
  let inQuote: string | null = null;
  let escaped = false;

  for (let i = openIdx; i < source.length; i++) {
    const ch = source[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inQuote) {
      if (ch === '\\') escaped = true;
      else if (ch === inQuote) inQuote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      continue;
    }
    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) return source.slice(openIdx, i + 1);
    }
  }
  return null;
}

function splitTopLevelObjects(arrayText: string): string[] {
  if (!arrayText || arrayText.length < 2) return [];
  const items: string[] = [];
  let depth = 0;
  let start = -1;
  let inQuote: string | null = null;
  let escaped = false;

  for (let i = 0; i < arrayText.length; i++) {
    const ch = arrayText[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inQuote) {
      if (ch === '\\') escaped = true;
      else if (ch === inQuote) inQuote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0 && start !== -1) {
        items.push(arrayText.slice(start, i + 1));
        start = -1;
      }
    }
  }
  return items;
}

function extractStringProp(objText: string, key: string): string | null {
  const re = new RegExp(`(?:^|[,{])${key}:"((?:\\\\.|[^"\\\\])*)"`);
  const match = objText.match(re);
  return match ? match[1] : null;
}

function extractBoolProp(objText: string, key: string): boolean {
  const re = new RegExp(`(?:^|[,{])${key}:(true|false)`);
  const match = objText.match(re);
  return match?.[1] === 'true';
}

function extractIdList(objText: string, key: string): string[] {
  const re = new RegExp(`${key}:\\[([^\\]]*)\\]`);
  const match = objText.match(re);
  if (!match) return [];
  return [...match[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

function extractSubtitlesFromProvider(
  provObj: string,
  fullHtml: string,
  headers: Record<string, string>
): ImaxSubtitleTrack[] {
  const subs: ImaxSubtitleTrack[] = [];
  const subsBlock = extractBalancedBlock(provObj, 'subtitles:[', '[', ']');

  if (subsBlock) {
    for (const subObj of splitTopLevelObjects(subsBlock)) {
      const file = extractStringProp(subObj, 'file');
      if (!file || !/^https?:\/\//i.test(file)) continue;
      subs.push({
        url: file,
        language: extractStringProp(subObj, 'language') || 'en',
        label: extractStringProp(subObj, 'label') || 'English',
        isDefault: extractBoolProp(subObj, 'default'),
        headers,
      });
    }
  }

  // Handle hoisted subtitle variable e.g. `subtitles:c` with `c[0]={language:"en",...,file:d}`
  if (subs.length === 0) {
    const varMatch = provObj.match(/subtitles:([a-zA-Z_$][\w$]*)[,}]/);
    if (varMatch) {
      const varName = varMatch[1];
      const escapedVar = varName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const hoistedRe = new RegExp(`${escapedVar}\\[\\d+\\]=\\{([^;]+)\\}`, 'g');
      for (const m of fullHtml.matchAll(hoistedRe)) {
        const entry = `{${m[1]}}`;
        let file = extractStringProp(entry, 'file');
        if (!file) {
          const fileVarMatch = entry.match(/file:([a-zA-Z_$][\w$]*)[,}]/);
          if (fileVarMatch) {
            const fv = fileVarMatch[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const valMatch = fullHtml.match(
              new RegExp(`(?:,|;|\\b)${fv}="(https?://[^"]+)"`)
            );
            file = valMatch?.[1] ?? null;
          }
        }
        if (file && /^https?:\/\//i.test(file)) {
          subs.push({
            url: file,
            language: extractStringProp(entry, 'language') || 'en',
            label: extractStringProp(entry, 'label') || 'English',
            isDefault: extractBoolProp(entry, 'default'),
            headers,
          });
        }
      }
    }
  }

  return subs;
}

async function resolveMiruroSingle(params: {
  title: string;
  englishTitle?: string;
  romajiTitle?: string;
  nativeTitle?: string;
  synonyms?: string[];
  malId?: number;
  anilistId?: number;
  tmdbId?: number;
  episode?: number;
  mode?: 'sub' | 'dub';
}): Promise<{ streams: ImaxDirectStream[]; subtitles: ImaxSubtitleTrack[] }> {
  const ep = Math.max(1, params.episode || 1);
  const mode = params.mode === 'dub' ? 'dub' : 'sub';

  const expectedAliases = buildExpectedAliases({
    title: params.title,
    englishTitle: params.englishTitle,
    romajiTitle: params.romajiTitle,
    nativeTitle: params.nativeTitle,
    synonyms: params.synonyms,
  });

  const searchQueries: string[] = [];
  for (const cand of [params.title, params.romajiTitle, params.englishTitle]) {
    const clean = (cand || '').trim();
    if (clean && !searchQueries.some((q) => q.toLowerCase() === clean.toLowerCase())) {
      searchQueries.push(clean);
    }
  }

  let items: {
    id: string;
    mal: string[];
    anilist: string[];
    tmdbTv: string[];
    english: string | null;
    romaji: string | null;
  }[] = [];

  for (const q of searchQueries.slice(0, 2)) {
    const searchRes = await fetchWithTimeout(
      `${MIRURO_BASE}/search?q=${encodeURIComponent(q)}`,
      {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml',
        },
      },
      7500
    );
    if (!searchRes.ok) {
      throw new Error(`Miruro search HTTP ${searchRes.status}`);
    }
    const searchHtml = await searchRes.text();
    if (/Just a moment/i.test(searchHtml)) {
      throw new Error('Upstream Cloudflare challenge');
    }

    const itemsBlock = extractBalancedBlock(searchHtml, 'items:[', '[', ']');
    const parsed = itemsBlock
      ? splitTopLevelObjects(itemsBlock)
          .map((obj) => {
            const id = extractStringProp(obj, 'id');
            if (!id) return null;
            const ext = extractBalancedBlock(obj, 'external_ids:{', '{', '}') || '';
            const titleObj = extractBalancedBlock(obj, 'title:{', '{', '}') || '';
            return {
              id,
              mal: extractIdList(ext, 'mal'),
              anilist: extractIdList(ext, 'anilist'),
              tmdbTv: extractIdList(ext, 'tmdb_tv'),
              english: extractStringProp(titleObj, 'english'),
              romaji: extractStringProp(titleObj, 'romaji'),
            };
          })
          .filter((x): x is NonNullable<typeof x> => Boolean(x))
      : [];

    if (parsed.length > 0) {
      items = parsed;
      const hasIdHit = parsed.some(
        (i) =>
          (params.malId && i.mal.includes(String(params.malId))) ||
          (params.anilistId && i.anilist.includes(String(params.anilistId))) ||
          (params.tmdbId && i.tmdbTv.includes(String(params.tmdbId)))
      );
      if (hasIdHit) break;
    }
  }

  if (!items.length) return { streams: [], subtitles: [] };

  const idMatch =
    (params.malId && items.find((i) => i.mal.includes(String(params.malId)))) ||
    (params.anilistId && items.find((i) => i.anilist.includes(String(params.anilistId)))) ||
    (params.tmdbId && items.find((i) => i.tmdbTv.includes(String(params.tmdbId))));

  let show = idMatch;
  let verification: StreamVerificationSourceMeta;

  if (show) {
    const idType: 'mal' | 'anilist' | 'tmdb' =
      params.malId && show.mal.includes(String(params.malId))
        ? 'mal'
        : params.anilistId && show.anilist.includes(String(params.anilistId))
          ? 'anilist'
          : 'tmdb';
    const matchedId =
      idType === 'mal'
        ? String(params.malId)
        : idType === 'anilist'
          ? String(params.anilistId)
          : String(params.tmdbId);
    const scored = scoreCandidateTitlesAgainstAliases(
      [show.english, show.romaji],
      expectedAliases
    );
    verification = {
      matchedBy: 'id',
      idType,
      matchedId,
      upstreamTitle: show.english || show.romaji || undefined,
      upstreamEpisode: ep,
      matchedAliasLabel: scored.matchedAliasLabel,
      similarityPct: scored.score > 0 ? scored.score : undefined,
    };
  } else {
    const ranked = items
      .map((item) => {
        const scored = scoreCandidateTitlesAgainstAliases(
          [item.english, item.romaji],
          expectedAliases
        );
        return { item, ...scored };
      })
      .sort((a, b) => b.score - a.score);

    const best = ranked[0];
    show = best.item;
    verification = {
      matchedBy:
        best.score >= 88
          ? 'alias_exact'
          : best.score >= 70
            ? 'alias_fuzzy'
            : 'fallback_first',
      upstreamTitle: show.english || show.romaji || undefined,
      upstreamEpisode: ep,
      matchedAliasLabel: best.matchedAliasLabel,
      similarityPct: best.score,
    };
  }

  const watchRes = await fetchWithTimeout(
    `${MIRURO_BASE}/watch/${encodeURIComponent(show.id)}/x?ep=${ep}`,
    {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
      },
    },
    7500
  );
  if (!watchRes.ok) {
    throw new Error(`Miruro watch HTTP ${watchRes.status}`);
  }
  const watchHtml = await watchRes.text();
  const tracksBlock = extractBalancedBlock(watchHtml, 'tracks:[', '[', ']');
  if (!tracksBlock) return { streams: [], subtitles: [] };

  const trackObjects = splitTopLevelObjects(tracksBlock);
  const wantedTracks = mode === 'dub' ? ['dub'] : ['ssub', 'sub'];
  const collected: ImaxDirectStream[] = [];
  const subtitles: ImaxSubtitleTrack[] = [];

  for (const trackName of wantedTracks) {
    const trackObj = trackObjects.find(
      (obj) => extractStringProp(obj, 'track') === trackName
    );
    if (!trackObj) continue;

    const providersBlock = extractBalancedBlock(trackObj, 'providers:[', '[', ']');
    if (!providersBlock) continue;

    for (const provObj of splitTopLevelObjects(providersBlock)) {
      const provider = extractStringProp(provObj, 'provider') || 'Miruro';
      const serversBlock = extractBalancedBlock(provObj, 'servers:[', '[', ']');
      if (!serversBlock) continue;

      let primaryHeaders: Record<string, string> = {};

      for (const srvObj of splitTopLevelObjects(serversBlock)) {
        const server = extractStringProp(srvObj, 'server') || 'default';
        const headersBlock = extractBalancedBlock(srvObj, 'headers:{', '{', '}') || '';
        const referer = extractStringProp(headersBlock, 'Referer');
        const origin =
          extractStringProp(headersBlock, 'Origin') ||
          (referer ? referer.replace(/^(https?:\/\/[^/]+).*$/, '$1') : null);

        const streamsBlock = extractBalancedBlock(srvObj, 'streams:[', '[', ']');
        if (!streamsBlock) continue;

        const headers: Record<string, string> = {};
        if (referer) headers.Referer = referer;
        if (origin) headers.Origin = origin;
        if (Object.keys(primaryHeaders).length === 0) primaryHeaders = headers;

        for (const streamObj of splitTopLevelObjects(streamsBlock)) {
          const url = extractStringProp(streamObj, 'url');
          if (!url || !/^https?:\/\//i.test(url)) continue;
          const format = extractStringProp(streamObj, 'format') || 'hls';
          const quality = extractStringProp(streamObj, 'quality');

          collected.push({
            url,
            format,
            quality: quality || null,
            provider,
            server: `Miruro • ${server}`,
            headers,
            verification,
          });
        }
      }

      for (const sub of extractSubtitlesFromProvider(provObj, watchHtml, primaryHeaders)) {
        subtitles.push(sub);
      }
    }
    if (collected.length > 0) break;
  }

  return { streams: collected, subtitles: normalizeSubtitleTracks(subtitles) };
}

async function resolveAnivexaSingle(params: {
  providerKey: 'anikoto' | 'animegg';
  providerLabel: string;
  title?: string;
  anilistId?: number;
  episode?: number;
  mode?: 'sub' | 'dub';
}): Promise<{ streams: ImaxDirectStream[]; subtitles: ImaxSubtitleTrack[] }> {
  if (!params.anilistId || params.anilistId <= 0) {
    return { streams: [], subtitles: [] };
  }
  const ep = Math.max(1, params.episode || 1);
  const mode = params.mode === 'dub' ? 'dub' : 'sub';

  const res = await fetchWithTimeout(
    `${ANIVEXA_BASE}/watch/${params.providerKey}/${params.anilistId}/${mode}/${params.providerKey}-${ep}`,
    { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } },
    5000
  );
  if (!res.ok) return { streams: [], subtitles: [] };
  const payload = await res.json().catch(() => null);
  const rows: any[] = Array.isArray(payload?.streams) ? payload.streams : [];

  const streams: ImaxDirectStream[] = [];
  const subtitles: ImaxSubtitleTrack[] = [];
  const seenUrls = new Set<string>();
  const seenSubUrls = new Set<string>();

  for (const row of rows) {
    const url = typeof row?.url === 'string' ? row.url.trim() : '';
    const rtype = String(row?.type || '').toLowerCase();
    if (!url || !/^https?:\/\//i.test(url)) continue;
    if (rtype === 'embed' || /\.htm(l)?($|\?)/i.test(url)) continue;
    if (rtype !== 'hls' && rtype !== 'mp4' && !/\.m3u8(\?|$)|\.mp4(\?|$)/i.test(url)) {
      continue;
    }

    const headers: Record<string, string> = { 'User-Agent': USER_AGENT };
    if (typeof row?.referer === 'string' && /^https?:\/\//i.test(row.referer)) {
      headers.Referer = row.referer;
      try {
        headers.Origin = new URL(row.referer).origin;
      } catch {
        // Ignore invalid origin
      }
    }

    if (Array.isArray(row?.subtitles)) {
      for (const sub of row.subtitles) {
        const subUrl = typeof sub?.url === 'string' ? sub.url.trim() : '';
        if (!subUrl || !/^https?:\/\//i.test(subUrl) || seenSubUrls.has(subUrl)) {
          continue;
        }
        if (String(sub?.kind || '').toLowerCase() === 'thumbnails') continue;
        seenSubUrls.add(subUrl);
        subtitles.push({
          url: subUrl,
          language: String(sub.srclang || sub.language || ''),
          label: String(sub.label || sub.srclang || sub.language || ''),
          isDefault: Boolean(sub.default),
          headers,
        });
      }
    }

    if (seenUrls.has(url)) continue;
    seenUrls.add(url);

    streams.push({
      url,
      format: rtype === 'mp4' || /\.mp4(\?|$)/i.test(url) ? 'mp4' : 'hls',
      quality: row.quality || 'Auto',
      provider: params.providerLabel,
      server: row.server
        ? `${params.providerLabel} • ${String(row.server)}`
        : params.providerLabel,
      headers,
      verification: {
        matchedBy: 'id',
        idType: 'anilist',
        matchedId: String(params.anilistId),
        upstreamTitle: params.title,
        upstreamEpisode: ep,
        similarityPct: 100,
      },
    });
  }

  return { streams, subtitles };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#8217;|&#039;|&apos;/g, "'")
    .replace(/&#8211;|&#8212;/g, '-')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number.parseInt(dec, 10) || 32))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractHentaiMamaCandidates(html: string): { url: string; slug: string; title: string }[] {
  const candidates: { url: string; slug: string; title: string }[] = [];
  const byUrl = new Map<string, { url: string; slug: string; title: string; explicit: boolean }>();

  // Focus on primary search result section if present so footer/sidebar widgets don't pollute matches
  const mainBody =
    html.match(/<div[^>]+class="[^"]*search-page[^"]*"[\s\S]*$/i)?.[0] ||
    html.split(/<aside|<footer|id="sidebar"/i)[0] ||
    html;

  const linkRe =
    /<a\b[^>]*href=["'](https:\/\/hentaimama\.io\/tvshows\/([^/"'\s<>]+)\/?)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of mainBody.matchAll(linkRe)) {
    const url = match[1].endsWith('/') ? match[1] : `${match[1]}/`;
    const slug = match[2];
    const inner = match[3] || '';

    const imgAlt = inner.match(/alt=["']([^"']+)["']/i)?.[1];
    const attrTitle = match[0].match(/title=["']([^"']+)["']/i)?.[1];
    const innerText = decodeHtmlEntities(inner);
    const explicitTitle = decodeHtmlEntities(attrTitle || imgAlt || innerText);
    const title = explicitTitle || slugToReadableTitle(slug);

    const existing = byUrl.get(url);
    if (!existing) {
      if (byUrl.size >= 24) break;
      const entry = { url, slug, title, explicit: Boolean(explicitTitle) };
      byUrl.set(url, entry);
      candidates.push(entry);
    } else if (!existing.explicit && explicitTitle) {
      existing.title = explicitTitle;
      existing.explicit = true;
    }
  }

  return candidates;
}

function extractHentaiMamaEpisodeMeta(
  epHtml: string,
  epUrl: string,
  fallbackTitle: string
): { upstreamTitle: string; upstreamEpisode: number | null } {
  const rawHeading =
    epHtml.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ||
    epHtml.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
    epHtml.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ||
    '';
  const cleaned = decodeHtmlEntities(rawHeading)
    .replace(/\s*[-|]\s*Hentaimama.*$/i, '')
    .trim();

  const epFromHeading = cleaned.match(/\b(?:episode|ep)\s*(\d+)\b/i)?.[1];
  const epFromSlug = epUrl.match(/-episode-(\d+)\/?/i)?.[1];
  const epStr = epFromHeading || epFromSlug;
  const upstreamEpisode = epStr ? Number.parseInt(epStr, 10) : null;

  const showTitle =
    cleaned.replace(/\s*[-:]?\s*\b(?:episode|ep)\s*\d+\b.*$/i, '').trim() ||
    fallbackTitle;

  return {
    upstreamTitle: showTitle,
    upstreamEpisode: Number.isFinite(upstreamEpisode) ? upstreamEpisode : null,
  };
}

export async function resolveHentaiMamaSingle(params: {
  title: string;
  englishTitle?: string;
  romajiTitle?: string;
  nativeTitle?: string;
  synonyms?: string[];
  episode?: number;
}): Promise<{ streams: ImaxDirectStream[]; subtitles: ImaxSubtitleTrack[] }> {
  const ep = Math.max(1, params.episode || 1);
  const expectedAliases = buildExpectedAliases({
    title: params.title,
    englishTitle: params.englishTitle,
    romajiTitle: params.romajiTitle,
    nativeTitle: params.nativeTitle,
    synonyms: params.synonyms,
  });

  const queries: string[] = [];
  for (const cand of [
    params.title,
    params.romajiTitle,
    params.englishTitle,
    params.nativeTitle,
    ...(params.synonyms || []),
  ]) {
    const clean = (cand || '').trim();
    if (clean && !queries.some((q) => q.toLowerCase() === clean.toLowerCase())) {
      queries.push(clean);
    }
    if (queries.length >= 3) break;
  }

  const searchHtmls = await Promise.all(
    queries.map((q) =>
      fetchWithTimeout(
        `https://hentaimama.io/?s=${encodeURIComponent(q)}`,
        { headers: { 'User-Agent': USER_AGENT } },
        5500
      )
        .then((r) => (r.ok ? r.text() : ''))
        .catch(() => '')
    )
  );

  const allCandidates: { url: string; slug: string; title: string }[] = [];
  const seenCandidateUrls = new Set<string>();
  for (const html of searchHtmls) {
    if (!html) continue;
    for (const c of extractHentaiMamaCandidates(html)) {
      if (!seenCandidateUrls.has(c.url)) {
        seenCandidateUrls.add(c.url);
        allCandidates.push(c);
      }
    }
  }

  if (allCandidates.length === 0) return { streams: [], subtitles: [] };

  const ranked = allCandidates
    .map((candidate) => {
      const slugReadable = slugToReadableTitle(candidate.slug);
      const scored = scoreCandidateTitlesAgainstAliases(
        [candidate.title, slugReadable],
        expectedAliases
      );
      return { candidate, ...scored };
    })
    .sort((a, b) => b.score - a.score);

  const best = ranked[0];
  const seriesUrl = best.candidate.url;
  const slug = best.candidate.slug;
  let epUrl = slug ? `https://hentaimama.io/episodes/${slug}-episode-${ep}/` : '';

  const seriesHtml = await fetchWithTimeout(
    seriesUrl,
    { headers: { 'User-Agent': USER_AGENT } },
    5000
  )
    .then((r) => (r.ok ? r.text() : ''))
    .catch(() => '');
  if (seriesHtml) {
    const epRe = new RegExp(
      `https:\\/\\/hentaimama\\.io\\/episodes\\/[^"'\\s<>]*-episode-${ep}\\/?`,
      'i'
    );
    const exactEp = seriesHtml.match(epRe)?.[0];
    if (exactEp) epUrl = exactEp;
  }
  if (!epUrl) return { streams: [], subtitles: [] };

  const epRes = await fetchWithTimeout(
    epUrl,
    { headers: { 'User-Agent': USER_AGENT, Referer: seriesUrl } },
    5500
  ).catch(() => null);
  if (!epRes?.ok) return { streams: [], subtitles: [] };
  const epHtml = await epRes.text();
  const postId =
    epHtml.match(/data-post=["'](\d+)["']/i)?.[1] ||
    epHtml.match(/id=["']post-(\d+)["']/i)?.[1];
  if (!postId) return { streams: [], subtitles: [] };

  const epMeta = extractHentaiMamaEpisodeMeta(epHtml, epUrl, best.candidate.title);
  const pageScored = scoreCandidateTitlesAgainstAliases(
    [epMeta.upstreamTitle, best.candidate.title, slugToReadableTitle(slug)],
    expectedAliases
  );
  const bestScore = Math.max(best.score, pageScored.score);
  const hmVerification: StreamVerificationSourceMeta = {
    matchedBy:
      bestScore >= 88
        ? 'alias_exact'
        : bestScore >= 70
          ? 'alias_fuzzy'
          : 'fallback_first',
    upstreamTitle: epMeta.upstreamTitle || best.candidate.title,
    upstreamEpisode: epMeta.upstreamEpisode,
    matchedAliasLabel: pageScored.score >= best.score ? pageScored.matchedAliasLabel : best.matchedAliasLabel,
    similarityPct: bestScore,
  };

  const ajaxRes = await fetchWithTimeout(
    'https://hentaimama.io/wp-admin/admin-ajax.php',
    {
      method: 'POST',
      headers: {
        'User-Agent': USER_AGENT,
        'Content-Type': 'application/x-www-form-urlencoded',
        Referer: epUrl,
      },
      body: `action=get_player_contents&a=${postId}`,
    },
    5500
  ).catch(() => null);
  if (!ajaxRes?.ok) return { streams: [], subtitles: [] };

  const embeds: unknown = await ajaxRes.json().catch(() => null);
  if (!Array.isArray(embeds) || embeds.length === 0) {
    return { streams: [], subtitles: [] };
  }

  const embedUrls = embeds
    .map((frag) => {
      if (typeof frag !== 'string') return null;
      const src = frag.match(/src=["']([^"']+)["']/i)?.[1];
      return src ? src.replace(/&#038;|&amp;/g, '&').replace(/\\\//g, '/') : null;
    })
    .filter((u): u is string => Boolean(u && /^https?:\/\//i.test(u)));

  const candidates: ImaxDirectStream[] = [];
  const seenUrls = new Set<string>();

  await Promise.all(
    embedUrls.slice(0, 5).map(async (embedUrl, idx) => {
      const eRes = await fetchWithTimeout(
        embedUrl,
        { headers: { 'User-Agent': USER_AGENT, Referer: epUrl } },
        4500
      ).catch(() => null);
      if (!eRes?.ok) return;
      const eHtml = await eRes.text();
      const unescaped = eHtml.replace(/\\\//g, '/');
      const mediaUrl =
        unescaped.match(/["']file["']\s*:\s*["'](https?:\/\/[^"']+\.(?:mp4|m3u8)[^"']*)["']/i)?.[1] ||
        unescaped.match(/https?:\/\/[^"'\s<>]+\.(?:mp4|m3u8)(?:\?[^"'\s<>]*)?/i)?.[0];
      if (!mediaUrl || seenUrls.has(mediaUrl)) return;
      seenUrls.add(mediaUrl);
      const isM3u8 = /\.m3u8(\?|$)/i.test(mediaUrl);
      const is1080 = /1080p/i.test(mediaUrl);
      candidates.push({
        url: mediaUrl,
        format: isM3u8 ? 'hls' : 'mp4',
        quality: isM3u8 ? 'Auto' : is1080 ? '1080p' : 'HD',
        provider: 'HentaiMama',
        server: `HentaiMama • Mirror ${idx + 1}`,
        headers: {
          'User-Agent': USER_AGENT,
          Referer: 'https://hentaimama.io/',
          Origin: 'https://hentaimama.io',
        },
        verification: hmVerification,
      });
    })
  );

  if (candidates.length === 0) return { streams: [], subtitles: [] };

  const checked = await Promise.all(
    candidates.map(async (s) => ({
      ...s,
      probeOk: await probeAnimeStream(s),
    }))
  );
  checked.sort((a, b) => {
    if (a.probeOk !== b.probeOk) return a.probeOk ? -1 : 1;
    if (a.format === 'hls' && b.format !== 'hls') return -1;
    if (a.format !== 'hls' && b.format === 'hls') return 1;
    if (a.quality === '1080p' && b.quality !== '1080p') return -1;
    if (a.quality !== '1080p' && b.quality === '1080p') return 1;
    return 0;
  });

  return { streams: checked, subtitles: [] };
}

async function probeAnimeStream(stream: ImaxDirectStream): Promise<boolean> {
  try {
    const headers: Record<string, string> = { ...(stream.headers || {}) };
    if (stream.format === 'mp4') headers.Range = 'bytes=0-1024';
    const r = await fetchWithTimeout(stream.url, { headers }, 2200);
    if (!r.ok && r.status !== 206) return false;
    if (stream.format === 'mp4') return true;
    const text = await r.text();
    return text.includes('#EXTM3U') || /\.m3u8|\.ts/i.test(text);
  } catch {
    return false;
  }
}

/**
 * Resolves anime direct streams by fanning out Miruro + Anikoto + Animegg
 * (plus HentaiMama in dev mode), keeping all mirrors with live probe status.
 */
export async function resolveMiruroStreamsFallback(params: {
  title: string;
  englishTitle?: string;
  romajiTitle?: string;
  nativeTitle?: string;
  synonyms?: string[];
  isAdult?: boolean;
  includeAdultServers?: boolean;
  malId?: number;
  anilistId?: number;
  tmdbId?: number;
  episode?: number;
  mode?: 'sub' | 'dub';
}): Promise<ImaxStreamBundle> {
  const providerTasks: {
    name: string;
    promise: Promise<{ streams: ImaxDirectStream[]; subtitles: ImaxSubtitleTrack[] }>;
  }[] = [
    { name: 'Miruro', promise: resolveMiruroSingle(params) },
    {
      name: 'Anikoto',
      promise: resolveAnivexaSingle({
        ...params,
        providerKey: 'anikoto',
        providerLabel: 'Anikoto',
      }),
    },
    {
      name: 'Animegg',
      promise: resolveAnivexaSingle({
        ...params,
        providerKey: 'animegg',
        providerLabel: 'Animegg',
      }),
    },
  ];
  if (params.includeAdultServers) {
    providerTasks.push({ name: 'HentaiMama', promise: resolveHentaiMamaSingle(params) });
  }

  const settledList = await Promise.allSettled(providerTasks.map((t) => t.promise));

  const candidates: ImaxDirectStream[] = [];
  const seenUrls = new Set<string>();
  const subtitles: ImaxSubtitleTrack[] = [];
  const rawProviderOutcome = new Map<
    string,
    { status: 'ready' | 'empty' | 'error'; detail?: string; urls: string[] }
  >();

  settledList.forEach((settled, idx) => {
    const provName = providerTasks[idx].name;
    if (settled.status !== 'fulfilled' || !settled.value) {
      rawProviderOutcome.set(provName, {
        status: 'error',
        detail:
          settled.status === 'rejected' && settled.reason instanceof Error
            ? settled.reason.message
            : 'Unavailable',
        urls: [],
      });
      return;
    }
    const provUrls: string[] = [];
    for (const s of settled.value.streams) {
      const taggedStream = { ...s, provider: s.provider || provName };
      provUrls.push(taggedStream.url);
      if (!seenUrls.has(taggedStream.url)) {
        seenUrls.add(taggedStream.url);
        candidates.push(taggedStream);
      }
    }
    for (const sub of settled.value.subtitles) {
      subtitles.push(sub);
    }
    rawProviderOutcome.set(provName, {
      status: provUrls.length > 0 ? 'ready' : 'empty',
      detail: provUrls.length > 0 ? undefined : 'No mirrors found',
      urls: provUrls,
    });
  });

  let streams: ImaxDirectStream[] = candidates;
  if (candidates.length > 0) {
    const probed = await Promise.all(
      candidates.slice(0, 16).map(async (s) => ({
        ...s,
        probeOk: typeof s.probeOk === 'boolean' ? s.probeOk : await probeAnimeStream(s),
      }))
    );
    const tail = candidates.slice(16).map((s) => ({ ...s, probeOk: undefined }));
    streams = [...probed, ...tail];
  }

  streams.sort((a, b) => {
    const aOffline = a.probeOk === false ? 1 : 0;
    const bOffline = b.probeOk === false ? 1 : 0;
    if (aOffline !== bOffline) return aOffline - bOffline;
    const isMismatch = (s: ImaxDirectStream) =>
      s.verification?.matchedBy === 'fallback_first' ||
      (typeof s.verification?.similarityPct === 'number' && s.verification.similarityPct < 70);
    const mismatchDiff = Number(isMismatch(a)) - Number(isMismatch(b));
    if (mismatchDiff !== 0) return mismatchDiff;
    if (params.includeAdultServers && params.isAdult) {
      const rank = (p?: string) =>
        p === 'HentaiMama' ? 0 : p === 'Anikoto' ? 1 : p === 'Animegg' ? 2 : 3;
      const diff = rank(a.provider) - rank(b.provider);
      if (diff !== 0) return diff;
    }
    if (a.format === 'hls' && b.format !== 'hls') return -1;
    if (a.format !== 'hls' && b.format === 'hls') return 1;
    return 0;
  });

  const probeByUrl = new Map(streams.map((s) => [s.url, s.probeOk]));
  const providerStatuses: ImaxProviderStatus[] = providerTasks.map(({ name }) => {
    const outcome = rawProviderOutcome.get(name);
    if (!outcome) {
      return { provider: name, status: 'empty', mirrorCount: 0, healthyCount: 0, detail: 'No mirrors found' };
    }
    const mirrorCount = outcome.urls.length;
    const healthyCount = outcome.urls.filter((u) => probeByUrl.get(u) !== false).length;
    return {
      provider: name,
      status: outcome.status,
      mirrorCount,
      healthyCount,
      detail:
        outcome.status === 'ready'
          ? `${healthyCount}/${mirrorCount} online`
          : outcome.detail,
    };
  });

  return {
    streams,
    subtitles: normalizeSubtitleTracks(subtitles),
    providerStatuses,
  };
}
