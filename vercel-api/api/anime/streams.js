import { normalizeSubtitleTracks } from '../../lib/subtitles.mjs';
import {
  buildExpectedAliases,
  scoreCandidateTitlesAgainstAliases,
  slugToReadableTitle,
} from '../../lib/verification.mjs';

const MIRURO_BASE = 'https://miruro.cx';
const ANIVEXA_BASE = 'https://anivexa-api-navy.vercel.app';
const ANILIST_ENDPOINT = 'https://graphql.anilist.co';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';

function extractBalancedBlock(source, marker, openChar, closeChar) {
  const startIdx = source.indexOf(marker);
  if (startIdx === -1) return null;
  const openIdx = source.indexOf(openChar, startIdx);
  if (openIdx === -1) return null;

  let depth = 0;
  let inQuote = null;
  let escaped = false;

  for (let i = openIdx; i < source.length; i++) {
    const ch = source[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inQuote) {
      if (ch === '\\') {
        escaped = true;
      } else if (ch === inQuote) {
        inQuote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      continue;
    }
    if (ch === openChar) {
      depth++;
    } else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        return source.slice(openIdx, i + 1);
      }
    }
  }
  return null;
}

function splitTopLevelObjects(arrayText) {
  if (!arrayText || arrayText.length < 2) return [];
  const items = [];
  let depth = 0;
  let start = -1;
  let inQuote = null;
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

function extractStringProp(objText, key) {
  const re = new RegExp(`(?:^|[,{])${key}:"((?:\\\\.|[^"\\\\])*)"`);
  const match = objText.match(re);
  return match ? match[1] : null;
}

function extractBoolProp(objText, key) {
  const re = new RegExp(`(?:^|[,{])${key}:(true|false)`);
  const match = objText.match(re);
  return match?.[1] === 'true';
}

function extractIdList(objText, key) {
  const re = new RegExp(`${key}:\\[([^\\]]*)\\]`);
  const match = objText.match(re);
  if (!match) return [];
  return [...match[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

function extractSubtitlesFromProvider(provObj, fullHtml, headers) {
  const subs = [];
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

function parseSearchItems(html) {
  const itemsBlock = extractBalancedBlock(html, 'items:[', '[', ']');
  if (!itemsBlock) return [];
  return splitTopLevelObjects(itemsBlock)
    .map((obj) => {
      const id = extractStringProp(obj, 'id');
      if (!id) return null;
      const extBlock = extractBalancedBlock(obj, 'external_ids:{', '{', '}') || '';
      const titleBlock = extractBalancedBlock(obj, 'title:{', '{', '}') || '';
      return {
        id,
        mal: extractIdList(extBlock, 'mal'),
        anilist: extractIdList(extBlock, 'anilist'),
        tmdbTv: extractIdList(extBlock, 'tmdb_tv'),
        english: extractStringProp(titleBlock, 'english'),
        romaji: extractStringProp(titleBlock, 'romaji'),
      };
    })
    .filter(Boolean);
}

function pickBestShow(items, { malId, anilistId, tmdbId, expectedAliases }) {
  if (!items.length) return { show: null, verification: null };

  const idMatch =
    (malId && items.find((item) => item.mal.includes(String(malId)))) ||
    (anilistId && items.find((item) => item.anilist.includes(String(anilistId)))) ||
    (tmdbId && items.find((item) => item.tmdbTv.includes(String(tmdbId))));

  if (idMatch) {
    const idType =
      malId && idMatch.mal.includes(String(malId))
        ? 'mal'
        : anilistId && idMatch.anilist.includes(String(anilistId))
          ? 'anilist'
          : 'tmdb';
    const matchedId =
      idType === 'mal'
        ? String(malId)
        : idType === 'anilist'
          ? String(anilistId)
          : String(tmdbId);
    const scored = scoreCandidateTitlesAgainstAliases(
      [idMatch.english, idMatch.romaji],
      expectedAliases
    );
    return {
      show: idMatch,
      verification: {
        matchedBy: 'id',
        idType,
        matchedId,
        upstreamTitle: idMatch.english || idMatch.romaji || undefined,
        matchedAliasLabel: scored.matchedAliasLabel,
        similarityPct: scored.score > 0 ? scored.score : undefined,
      },
    };
  }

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
  return {
    show: best.item,
    verification: {
      matchedBy:
        best.score >= 88
          ? 'alias_exact'
          : best.score >= 70
            ? 'alias_fuzzy'
            : 'fallback_first',
      upstreamTitle: best.item.english || best.item.romaji || undefined,
      matchedAliasLabel: best.matchedAliasLabel,
      similarityPct: best.score,
    },
  };
}

function parseTracks(html, mode) {
  const tracksBlock = extractBalancedBlock(html, 'tracks:[', '[', ']');
  if (!tracksBlock) return { streams: [], subtitles: [] };

  const wantedTracks = mode === 'dub' ? ['dub'] : ['ssub', 'sub'];
  const trackObjects = splitTopLevelObjects(tracksBlock);
  const collected = [];
  const subtitles = [];
  const seenSubUrls = new Set();

  for (const trackName of wantedTracks) {
    const trackObj = trackObjects.find(
      (obj) => extractStringProp(obj, 'track') === trackName
    );
    if (!trackObj) continue;

    const providersBlock = extractBalancedBlock(trackObj, 'providers:[', '[', ']');
    if (!providersBlock) continue;

    for (const provObj of splitTopLevelObjects(providersBlock)) {
      const provider = extractStringProp(provObj, 'provider') || 'imax';
      const serversBlock = extractBalancedBlock(provObj, 'servers:[', '[', ']');
      if (!serversBlock) continue;

      let primaryHeaders = {};

      for (const srvObj of splitTopLevelObjects(serversBlock)) {
        const server = extractStringProp(srvObj, 'server') || 'default';
        const headersBlock = extractBalancedBlock(srvObj, 'headers:{', '{', '}') || '';
        const referer = extractStringProp(headersBlock, 'Referer');
        const origin =
          extractStringProp(headersBlock, 'Origin') ||
          (referer ? referer.replace(/^(https?:\/\/[^/]+).*$/, '$1') : null);

        const streamsBlock = extractBalancedBlock(srvObj, 'streams:[', '[', ']');
        if (!streamsBlock) continue;

        const headers = {};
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
            server,
            headers,
          });
        }
      }

      for (const sub of extractSubtitlesFromProvider(provObj, html, primaryHeaders)) {
        if (!seenSubUrls.has(sub.url)) {
          seenSubUrls.add(sub.url);
          subtitles.push(sub);
        }
      }
    }

    if (collected.length > 0) break;
  }

  // Prefer HLS streams first for adaptive playback
  collected.sort((a, b) => {
    if (a.format === 'hls' && b.format !== 'hls') return -1;
    if (a.format !== 'hls' && b.format === 'hls') return 1;
    return 0;
  });

  subtitles.sort((a, b) => {
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    const aEn = a.language.toLowerCase().startsWith('en') ? 0 : 1;
    const bEn = b.language.toLowerCase().startsWith('en') ? 0 : 1;
    return aEn - bEn;
  });

  return { streams: collected, subtitles };
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 6000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchHtml(url) {
  const res = await fetchWithTimeout(
    url,
    {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
      },
    },
    8000
  );
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Upstream HTTP ${res.status}`);
  }
  if (/Just a moment/i.test(text)) {
    throw new Error('Upstream Cloudflare challenge');
  }
  return text;
}

async function resolveMiruroProvider({
  title,
  englishTitle,
  romajiTitle,
  nativeTitle,
  synonyms,
  malId,
  anilistId,
  tmdbId,
  ep,
  mode,
}) {
  const expectedAliases = buildExpectedAliases({
    title,
    englishTitle,
    romajiTitle,
    nativeTitle,
    synonyms,
  });

  const searchQueries = [];
  for (const cand of [title, romajiTitle, englishTitle]) {
    const clean = String(cand || '').trim();
    if (clean && !searchQueries.some((q) => q.toLowerCase() === clean.toLowerCase())) {
      searchQueries.push(clean);
    }
  }

  let items = [];
  for (const q of searchQueries.slice(0, 2)) {
    const searchHtml = await fetchHtml(`${MIRURO_BASE}/search?q=${encodeURIComponent(q)}`);
    const parsed = parseSearchItems(searchHtml);
    if (parsed.length > 0) {
      items = parsed;
      const hasIdHit = parsed.some(
        (i) =>
          (malId && i.mal.includes(String(malId))) ||
          (anilistId && i.anilist.includes(String(anilistId))) ||
          (tmdbId && i.tmdbTv.includes(String(tmdbId)))
      );
      if (hasIdHit) break;
    }
  }

  const { show, verification } = pickBestShow(items, {
    malId,
    anilistId,
    tmdbId,
    expectedAliases,
  });
  if (!show) return { streams: [], subtitles: [], showId: null, title };

  const watchHtml = await fetchHtml(
    `${MIRURO_BASE}/watch/${encodeURIComponent(show.id)}/x?ep=${ep}`
  );
  const { streams, subtitles } = parseTracks(watchHtml, mode);
  return {
    streams: streams.map((s) => ({
      ...s,
      provider: s.provider || 'Miruro',
      server: s.server ? `Miruro • ${s.server}` : 'Miruro',
      verification: {
        ...verification,
        upstreamEpisode: ep,
      },
    })),
    subtitles,
    showId: show.id,
    title: show.english || show.romaji || title,
  };
}

async function ensureAniListId({ anilistId, malId, title }) {
  if (anilistId && Number(anilistId) > 0) return Number(anilistId);
  const query = malId
    ? 'query($idMal:Int){Media(idMal:$idMal,type:ANIME){id}}'
    : 'query($search:String){Media(search:$search,type:ANIME){id}}';
  const variables = malId ? { idMal: Number(malId) } : { search: title };
  try {
    const res = await fetchWithTimeout(
      ANILIST_ENDPOINT,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ query, variables }),
      },
      3500
    );
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    const id = json?.data?.Media?.id;
    return typeof id === 'number' && id > 0 ? id : null;
  } catch {
    return null;
  }
}

async function resolveAnivexaProvider({
  providerKey,
  providerLabel,
  title,
  anilistId,
  malId,
  ep,
  mode,
}) {
  const resolvedAniId = await ensureAniListId({ anilistId, malId, title });
  if (!resolvedAniId) return { streams: [], subtitles: [] };

  const res = await fetchWithTimeout(
    `${ANIVEXA_BASE}/watch/${providerKey}/${resolvedAniId}/${mode}/${providerKey}-${ep}`,
    { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } },
    5000
  );
  if (!res.ok) return { streams: [], subtitles: [] };
  const payload = await res.json().catch(() => null);
  const rows = Array.isArray(payload?.streams) ? payload.streams : [];

  const streams = [];
  const subtitles = [];
  const seenUrls = new Set();
  const seenSubUrls = new Set();

  for (const row of rows) {
    const url = typeof row?.url === 'string' ? row.url.trim() : '';
    const rtype = String(row?.type || '').toLowerCase();
    if (!url || !/^https?:\/\//i.test(url)) continue;
    if (rtype === 'embed' || /\.htm(l)?($|\?)/i.test(url)) continue;
    if (rtype !== 'hls' && rtype !== 'mp4' && !/\.m3u8(\?|$)|\.mp4(\?|$)/i.test(url)) {
      continue;
    }

    const headers = { 'User-Agent': USER_AGENT };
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
          language: sub.srclang || sub.language || '',
          label: sub.label || sub.srclang || sub.language || '',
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
      provider: providerLabel,
      server: row.server ? `${providerLabel} • ${row.server}` : providerLabel,
      headers,
      verification: {
        matchedBy: 'id',
        idType: 'anilist',
        matchedId: String(resolvedAniId),
        upstreamTitle: title,
        upstreamEpisode: ep,
        similarityPct: 100,
      },
    });
  }

  return { streams, subtitles };
}

function decodeHtmlEntities(input) {
  return String(input || '')
    .replace(/&#8217;|&#039;|&apos;/g, "'")
    .replace(/&#8211;|&#8212;/g, '-')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number.parseInt(dec, 10) || 32))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractHentaiMamaCandidates(html) {
  const candidates = [];
  const byUrl = new Map();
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

function extractHentaiMamaEpisodeMeta(epHtml, epUrl, fallbackTitle) {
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
    cleaned.replace(/\s*[-:]?\s*\b(?:episode|ep)\s*\d+\b.*$/i, '').trim() || fallbackTitle;

  return {
    upstreamTitle: showTitle,
    upstreamEpisode: Number.isFinite(upstreamEpisode) ? upstreamEpisode : null,
  };
}

async function resolveHentaiMamaProvider({
  title,
  englishTitle,
  romajiTitle,
  nativeTitle,
  synonyms = [],
  ep,
}) {
  const expectedAliases = buildExpectedAliases({
    title,
    englishTitle,
    romajiTitle,
    nativeTitle,
    synonyms,
  });

  const queries = [];
  for (const cand of [title, romajiTitle, englishTitle, nativeTitle, ...synonyms]) {
    const clean = String(cand || '').trim();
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

  const allCandidates = [];
  const seenCandidateUrls = new Set();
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
      const scored = scoreCandidateTitlesAgainstAliases(
        [candidate.title, slugToReadableTitle(candidate.slug)],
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
  const hmVerification = {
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

  const embeds = await ajaxRes.json().catch(() => null);
  if (!Array.isArray(embeds) || embeds.length === 0) {
    return { streams: [], subtitles: [] };
  }

  const embedUrls = embeds
    .map((frag) => {
      if (typeof frag !== 'string') return null;
      const src = frag.match(/src=["']([^"']+)["']/i)?.[1];
      return src ? src.replace(/&#038;|&amp;/g, '&').replace(/\\\//g, '/') : null;
    })
    .filter((u) => Boolean(u && /^https?:\/\//i.test(u)));

  const candidates = [];
  const seenUrls = new Set();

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

  return { streams: candidates, subtitles: [] };
}

async function probeAnimeStream(stream) {
  const t0 = Date.now();
  try {
    const headers = { ...(stream.headers || {}) };
    if (stream.format === 'mp4') headers.Range = 'bytes=0-1024';
    const r = await fetchWithTimeout(stream.url, { headers }, 2200);
    if (!r.ok && r.status !== 206) return { ok: false, latencyMs: 9999 };
    if (stream.format === 'mp4') return { ok: true, latencyMs: Date.now() - t0 };
    const text = await r.text();
    const valid = text.includes('#EXTM3U') || /\.m3u8|\.ts/i.test(text);
    return { ok: valid, latencyMs: Date.now() - t0 };
  } catch {
    return { ok: false, latencyMs: 9999 };
  }
}

async function dedupeAndProbeAnimeStreams(candidates, isAdult = false) {
  const deduped = [];
  const seen = new Set();
  for (const s of candidates) {
    if (!s?.url || seen.has(s.url)) continue;
    seen.add(s.url);
    deduped.push(s);
  }
  if (deduped.length === 0) return [];

  const results = await Promise.all(
    deduped.slice(0, 16).map(async (s, idx) => ({
      stream: s,
      idx,
      probe: await probeAnimeStream(s),
    }))
  );
  const tail = deduped.slice(16).map((s, idx) => ({
    stream: s,
    idx: idx + 16,
    probe: { ok: undefined, latencyMs: 9999 },
  }));

  return [...results, ...tail]
    .sort((a, b) => {
      const aOffline = a.probe.ok === false ? 1 : 0;
      const bOffline = b.probe.ok === false ? 1 : 0;
      if (aOffline !== bOffline) return aOffline - bOffline;
      const isMismatch = (s) =>
        s.verification?.matchedBy === 'fallback_first' ||
        (typeof s.verification?.similarityPct === 'number' && s.verification.similarityPct < 70);
      const mismatchDiff = Number(isMismatch(a.stream)) - Number(isMismatch(b.stream));
      if (mismatchDiff !== 0) return mismatchDiff;
      if (isAdult) {
        const rank = (p) =>
          p === 'HentaiMama' ? 0 : p === 'Anikoto' ? 1 : p === 'Animegg' ? 2 : 3;
        const diff = rank(a.stream.provider) - rank(b.stream.provider);
        if (diff !== 0) return diff;
      }
      if (a.stream.format === 'hls' && b.stream.format !== 'hls') return -1;
      if (a.stream.format !== 'hls' && b.stream.format === 'hls') return 1;
      return a.idx - b.idx;
    })
    .map((r) => ({
      ...r.stream,
      probeOk: r.probe.ok,
    }));
}

const ANIMESALT_WEB = 'https://animesalt.pw';
const RAVOK_BASE = 'https://ravok.buzz';

function buildAnimeSaltSlugs(titles) {
  const slugs = new Set();
  for (const raw of titles) {
    const s = String(raw || '')
      .toLowerCase()
      .replace(/['’`]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!s) continue;
    slugs.add(s);
    if (s.startsWith('crayon-')) {
      const noCrayon = s.replace(/^crayon-/, '');
      slugs.add(noCrayon);
      slugs.add(noCrayon.replace(/-/g, ''));
    }
    if (s.includes('shin-chan')) {
      slugs.add(s.replace(/shin-chan/g, 'shinchan'));
    }
  }
  return [...slugs].slice(0, 5);
}

async function resolveAnimeSaltAnimeProvider({
  title,
  englishTitle,
  romajiTitle,
  synonyms = [],
  ep = 1,
}) {
  const titles = [title, englishTitle, romajiTitle, ...synonyms].filter(
    (t) => typeof t === 'string' && t.trim().length > 0
  );
  const slugs = buildAnimeSaltSlugs(titles);
  if (slugs.length === 0) return { streams: [], subtitles: [] };

  try {
    const pages = await Promise.all(
      slugs.map(async (s) => {
        const pageUrl = `${ANIMESALT_WEB}/episode/${s}-1x${ep}/`;
        const r = await fetchWithTimeout(
          pageUrl,
          { headers: { Accept: 'text/html', 'User-Agent': USER_AGENT } },
          3500
        ).catch(() => null);
        if (!r || !r.ok) return null;
        const html = await r.text();
        const m = html.match(/https:\/\/ravok\.buzz\/video\/([a-f0-9]+)/i);
        return m ? { hash: m[1], pageUrl } : null;
      })
    );
    const hit = pages.find(Boolean);
    if (!hit) return { streams: [], subtitles: [] };

    const body = `hash=${encodeURIComponent(hit.hash)}&r=${encodeURIComponent(`${ANIMESALT_WEB}/`)}`;
    const res = await fetchWithTimeout(
      `${RAVOK_BASE}/player/index.php?data=${encodeURIComponent(hit.hash)}&do=getVideo`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-Requested-With': 'XMLHttpRequest',
          Origin: RAVOK_BASE,
          Referer: `${RAVOK_BASE}/video/${hit.hash}`,
          'User-Agent': USER_AGENT,
        },
        body,
      },
      3500
    );
    if (!res.ok) return { streams: [], subtitles: [] };
    const json = await res.json().catch(() => null);
    const streamUrl =
      typeof json?.videoSource === 'string' && json.videoSource
        ? json.videoSource
        : typeof json?.securedLink === 'string' && json.securedLink
          ? json.securedLink
          : null;
    if (!streamUrl || !/^https?:\/\//i.test(streamUrl)) {
      return { streams: [], subtitles: [] };
    }

    return {
      title,
      streams: [
        {
          url: streamUrl,
          format: /\.mp4(\?|$)/i.test(streamUrl) ? 'mp4' : 'hls',
          quality: 'HD',
          provider: 'AnimeSalt',
          server: 'AnimeSalt • Hindi / Multi-Audio',
          headers: {
            Referer: `${RAVOK_BASE}/`,
            Origin: RAVOK_BASE,
            'User-Agent': USER_AGENT,
          },
          verification: {
            matchedBy: 'alias_exact',
            matchedId: hit.pageUrl,
            upstreamTitle: title,
            upstreamEpisode: ep,
          },
        },
      ],
      subtitles: [],
    };
  } catch {
    return { streams: [], subtitles: [] };
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const title = typeof req.query?.title === 'string' ? req.query.title.trim() : '';
  const englishTitle =
    typeof req.query?.englishTitle === 'string' ? req.query.englishTitle.trim() : '';
  const romajiTitle =
    typeof req.query?.romajiTitle === 'string' ? req.query.romajiTitle.trim() : '';
  const nativeTitle =
    typeof req.query?.nativeTitle === 'string' ? req.query.nativeTitle.trim() : '';
  const synonyms =
    typeof req.query?.synonyms === 'string'
      ? req.query.synonyms
          .split('||')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
  const isAdult = req.query?.isAdult === '1' || req.query?.isAdult === 'true';
  const malId = typeof req.query?.malId === 'string' ? req.query.malId.trim() : '';
  const anilistId =
    typeof req.query?.anilistId === 'string' ? req.query.anilistId.trim() : '';
  const tmdbId = typeof req.query?.tmdbId === 'string' ? req.query.tmdbId.trim() : '';
  const ep = Math.max(1, Number.parseInt(String(req.query?.ep || '1'), 10) || 1);
  const mode = req.query?.mode === 'dub' ? 'dub' : 'sub';

  if (!title) {
    return res.status(400).json({ error: 'Missing required title query parameter.' });
  }

  try {
    const providerTasks = [
      {
        name: 'Miruro',
        promise: resolveMiruroProvider({
          title,
          englishTitle,
          romajiTitle,
          nativeTitle,
          synonyms,
          malId,
          anilistId,
          tmdbId,
          ep,
          mode,
        }),
      },
      {
        name: 'Anikoto',
        promise: resolveAnivexaProvider({
          providerKey: 'anikoto',
          providerLabel: 'Anikoto',
          title,
          anilistId,
          malId,
          ep,
          mode,
        }),
      },
      {
        name: 'Animegg',
        promise: resolveAnivexaProvider({
          providerKey: 'animegg',
          providerLabel: 'Animegg',
          title,
          anilistId,
          malId,
          ep,
          mode,
        }),
      },
      {
        name: 'AnimeSalt',
        promise: resolveAnimeSaltAnimeProvider({
          title,
          englishTitle,
          romajiTitle,
          synonyms,
          ep,
        }),
      },
    ];
    if (isAdult) {
      providerTasks.push({
        name: 'HentaiMama',
        promise: resolveHentaiMamaProvider({
          title,
          englishTitle,
          romajiTitle,
          nativeTitle,
          synonyms,
          ep,
        }),
      });
    }

    const settledList = await Promise.allSettled(providerTasks.map((t) => t.promise));

    const rawStreams = [];
    const subtitles = [];
    const seenSubUrls = new Set();
    let showId = null;
    let resolvedTitle = title;
    const rawOutcome = new Map();

    settledList.forEach((settled, idx) => {
      const provName = providerTasks[idx].name;
      if (settled.status !== 'fulfilled' || !settled.value) {
        rawOutcome.set(provName, {
          status: 'error',
          detail:
            settled.status === 'rejected' && settled.reason instanceof Error
              ? settled.reason.message
              : 'Unavailable',
          urls: [],
        });
        return;
      }

      const value = settled.value;
      if (value.showId) showId = value.showId;
      if (value.title) resolvedTitle = value.title;

      const provUrls = [];
      for (const s of value.streams || []) {
        const tagged = { ...s, provider: s.provider || provName };
        provUrls.push(tagged.url);
        rawStreams.push(tagged);
      }
      for (const sub of value.subtitles || []) {
        if (!seenSubUrls.has(sub.url)) {
          seenSubUrls.add(sub.url);
          subtitles.push(sub);
        }
      }

      rawOutcome.set(provName, {
        status: provUrls.length > 0 ? 'ready' : 'empty',
        detail: provUrls.length > 0 ? undefined : 'No mirrors found',
        urls: provUrls,
      });
    });

    const streams = await dedupeAndProbeAnimeStreams(rawStreams, isAdult);
    const normalizedSubtitles = normalizeSubtitleTracks(subtitles);
    const probeByUrl = new Map(streams.map((s) => [s.url, s.probeOk]));

    const providerStatuses = providerTasks.map(({ name }) => {
      const outcome = rawOutcome.get(name);
      if (!outcome) {
        return {
          provider: name,
          status: 'empty',
          mirrorCount: 0,
          healthyCount: 0,
          detail: 'No mirrors found',
        };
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

    if (streams.length === 0) {
      return res.status(404).json({
        error: `No ${mode.toUpperCase()} streams found for episode ${ep}.`,
        showId,
        providerStatuses,
      });
    }

    return res.status(200).json({
      showId,
      title: resolvedTitle,
      episode: ep,
      mode,
      streams,
      subtitles: normalizedSubtitles,
      providerStatuses,
    });
  } catch (err) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to resolve anime stream.',
    });
  }
}
