import { normalizeSubtitleTracks } from '../../lib/subtitles.mjs';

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

function pickBestShow(items, { malId, anilistId, tmdbId, title }) {
  if (!items.length) return null;
  if (malId) {
    const malHit = items.find((item) => item.mal.includes(String(malId)));
    if (malHit) return malHit;
  }
  if (anilistId) {
    const aniHit = items.find((item) => item.anilist.includes(String(anilistId)));
    if (aniHit) return aniHit;
  }
  if (tmdbId) {
    const tmdbHit = items.find((item) => item.tmdbTv.includes(String(tmdbId)));
    if (tmdbHit) return tmdbHit;
  }
  if (title) {
    const needle = title.trim().toLowerCase();
    const exactHit = items.find(
      (item) =>
        item.english?.toLowerCase() === needle ||
        item.romaji?.toLowerCase() === needle
    );
    if (exactHit) return exactHit;
  }
  return items[0];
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

async function resolveMiruroProvider({ title, malId, anilistId, tmdbId, ep, mode }) {
  const searchHtml = await fetchHtml(
    `${MIRURO_BASE}/search?q=${encodeURIComponent(title)}`
  );
  const items = parseSearchItems(searchHtml);
  const show = pickBestShow(items, { malId, anilistId, tmdbId, title });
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

async function resolveAnikotoProvider({ title, anilistId, malId, ep, mode }) {
  const resolvedAniId = await ensureAniListId({ anilistId, malId, title });
  if (!resolvedAniId) return { streams: [], subtitles: [] };

  const res = await fetchWithTimeout(
    `${ANIVEXA_BASE}/watch/anikoto/${resolvedAniId}/${mode}/anikoto-${ep}`,
    { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } },
    5500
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
      provider: 'Anikoto',
      server: row.server ? `Anikoto • ${row.server}` : 'Anikoto',
      headers,
    });
  }

  return { streams, subtitles };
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

async function dedupeAndProbeAnimeStreams(candidates) {
  const deduped = [];
  const seen = new Set();
  for (const s of candidates) {
    if (!s?.url || seen.has(s.url)) continue;
    seen.add(s.url);
    deduped.push(s);
  }
  if (deduped.length === 0) return [];

  const results = await Promise.all(
    deduped.slice(0, 10).map(async (s, idx) => ({
      stream: s,
      idx,
      probe: await probeAnimeStream(s),
    }))
  );

  const healthy = results
    .filter((r) => r.probe.ok)
    .sort((a, b) => {
      if (a.stream.format === 'hls' && b.stream.format !== 'hls') return -1;
      if (a.stream.format !== 'hls' && b.stream.format === 'hls') return 1;
      return a.idx - b.idx;
    })
    .map((r) => r.stream);

  return healthy.length > 0 ? healthy : deduped;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const title = typeof req.query?.title === 'string' ? req.query.title.trim() : '';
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
    const [miruroRes, anikotoRes] = await Promise.allSettled([
      resolveMiruroProvider({ title, malId, anilistId, tmdbId, ep, mode }),
      resolveAnikotoProvider({ title, anilistId, malId, ep, mode }),
    ]);

    const rawStreams = [];
    const subtitles = [];
    const seenSubUrls = new Set();
    let showId = null;
    let resolvedTitle = title;

    if (miruroRes.status === 'fulfilled' && miruroRes.value) {
      rawStreams.push(...miruroRes.value.streams);
      if (miruroRes.value.showId) showId = miruroRes.value.showId;
      if (miruroRes.value.title) resolvedTitle = miruroRes.value.title;
      for (const sub of miruroRes.value.subtitles) {
        if (!seenSubUrls.has(sub.url)) {
          seenSubUrls.add(sub.url);
          subtitles.push(sub);
        }
      }
    }

    if (anikotoRes.status === 'fulfilled' && anikotoRes.value) {
      rawStreams.push(...anikotoRes.value.streams);
      for (const sub of anikotoRes.value.subtitles) {
        if (!seenSubUrls.has(sub.url)) {
          seenSubUrls.add(sub.url);
          subtitles.push(sub);
        }
      }
    }

    const streams = await dedupeAndProbeAnimeStreams(rawStreams);
    const normalizedSubtitles = normalizeSubtitleTracks(subtitles);

    if (streams.length === 0) {
      return res.status(404).json({
        error: `No ${mode.toUpperCase()} streams found for episode ${ep}.`,
        showId,
      });
    }

    return res.status(200).json({
      showId,
      title: resolvedTitle,
      episode: ep,
      mode,
      streams,
      subtitles: normalizedSubtitles,
    });
  } catch (err) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to resolve anime stream.',
    });
  }
}
