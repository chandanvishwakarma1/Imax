import type { ImaxDirectStream, ImaxSubtitleTrack } from '@/api/anilist';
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
  malId?: number;
  anilistId?: number;
  tmdbId?: number;
  episode?: number;
  mode?: 'sub' | 'dub';
}): Promise<{ streams: ImaxDirectStream[]; subtitles: ImaxSubtitleTrack[] }> {
  const ep = Math.max(1, params.episode || 1);
  const mode = params.mode === 'dub' ? 'dub' : 'sub';

  const searchRes = await fetchWithTimeout(
    `${MIRURO_BASE}/search?q=${encodeURIComponent(params.title)}`,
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
  const items = itemsBlock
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

  if (!items.length) return { streams: [], subtitles: [] };

  const needle = params.title.trim().toLowerCase();
  const show =
    (params.malId && items.find((i) => i.mal.includes(String(params.malId)))) ||
    (params.anilistId && items.find((i) => i.anilist.includes(String(params.anilistId)))) ||
    (params.tmdbId && items.find((i) => i.tmdbTv.includes(String(params.tmdbId)))) ||
    items.find(
      (i) => i.english?.toLowerCase() === needle || i.romaji?.toLowerCase() === needle
    ) ||
    items[0];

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

async function resolveAnikotoSingle(params: {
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
    `${ANIVEXA_BASE}/watch/anikoto/${params.anilistId}/${mode}/anikoto-${ep}`,
    { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } },
    5500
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
      provider: 'Anikoto',
      server: row.server ? `Anikoto • ${String(row.server)}` : 'Anikoto',
      headers,
    });
  }

  return { streams, subtitles };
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
 * Resolves anime direct streams by fanning out Miruro + Anikoto in parallel,
 * verifying healthy HLS/MP4 manifests, and merging subtitles.
 */
export async function resolveMiruroStreamsFallback(params: {
  title: string;
  malId?: number;
  anilistId?: number;
  tmdbId?: number;
  episode?: number;
  mode?: 'sub' | 'dub';
}): Promise<{ streams: ImaxDirectStream[]; subtitles: ImaxSubtitleTrack[] }> {
  const [miruroRes, anikotoRes] = await Promise.allSettled([
    resolveMiruroSingle(params),
    resolveAnikotoSingle(params),
  ]);

  const candidates: ImaxDirectStream[] = [];
  const seenUrls = new Set<string>();
  const subtitles: ImaxSubtitleTrack[] = [];
  const seenSubUrls = new Set<string>();

  for (const settled of [miruroRes, anikotoRes]) {
    if (settled.status !== 'fulfilled' || !settled.value) continue;
    for (const s of settled.value.streams) {
      if (!seenUrls.has(s.url)) {
        seenUrls.add(s.url);
        candidates.push(s);
      }
    }
    for (const sub of settled.value.subtitles) {
      if (!seenSubUrls.has(sub.url)) {
        seenSubUrls.add(sub.url);
        subtitles.push(sub);
      }
    }
  }

  let streams = candidates;
  if (candidates.length > 0) {
    const probed = await Promise.all(
      candidates.slice(0, 10).map(async (s) => ({
        stream: s,
        ok: await probeAnimeStream(s),
      }))
    );
    const healthy = probed.filter((p) => p.ok).map((p) => p.stream);
    if (healthy.length > 0) {
      streams = healthy;
    }
  }

  streams.sort((a, b) => {
    if (a.format === 'hls' && b.format !== 'hls') return -1;
    if (a.format !== 'hls' && b.format === 'hls') return 1;
    return 0;
  });

  return { streams, subtitles: normalizeSubtitleTracks(subtitles) };
}
