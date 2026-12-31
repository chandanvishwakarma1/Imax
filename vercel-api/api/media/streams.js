import { Buffer } from 'node:buffer';
import crypto from 'node:crypto';
import {
  normalizeSubtitleTracks,
  resolveSubtitleLanguage,
} from '../../lib/subtitles.mjs';

const VIDLINK_KEY_HEX =
  'c75136c5668bbfe65a7ecad431a745db68b5f381555b38d8f6c699449cf11fcd';
const VIDLINK_BASE = 'https://vidlink.pro';
const VIDROCK_BASE = 'https://vidrock.net';
const VIDROCK_KEY = Buffer.from(
  '7f3e9c2a8b5d1f4e6a9c3b7d2e5f8a1c4b6d9e2f5a8c1b4d7e9f2a5c8b1d4e7f',
  'hex'
);
const OPENSUBTITLES_STREMIO = 'https://opensubtitles-v3.strem.io';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';
const VIDLINK_HEADERS = {
  Referer: 'https://vidlink.pro/',
  Origin: 'https://vidlink.pro',
};
const VIDROCK_HEADERS = {
  Referer: 'https://vidrock.net/',
  Origin: 'https://vidrock.net',
};

const SIGMA = Buffer.from('expand 32-byte k');
const MINUSP = [5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 252];

function rotl32(v, c) {
  return ((v << c) | (v >>> (32 - c))) >>> 0;
}
function ld32(x, i) {
  return (x[i] | (x[i + 1] << 8) | (x[i + 2] << 16) | (x[i + 3] << 24)) >>> 0;
}
function st32(x, i, u) {
  x[i] = u & 255;
  x[i + 1] = (u >>> 8) & 255;
  x[i + 2] = (u >>> 16) & 255;
  x[i + 3] = (u >>> 24) & 255;
}
function salsaCore(out, inp, k, c, hs) {
  const x = new Uint32Array(16);
  const y = new Uint32Array(16);
  for (let i = 0; i < 4; i++) {
    x[5 * i] = ld32(c, 4 * i);
    x[1 + i] = ld32(k, 4 * i);
    x[11 + i] = ld32(k, 16 + 4 * i);
    x[6 + i] = ld32(inp, 4 * i);
  }
  for (let i = 0; i < 16; i++) y[i] = x[i];
  for (let i = 0; i < 20; i += 2) {
    x[4] ^= rotl32(x[0] + x[12], 7);
    x[8] ^= rotl32(x[4] + x[0], 9);
    x[12] ^= rotl32(x[8] + x[4], 13);
    x[0] ^= rotl32(x[12] + x[8], 18);
    x[9] ^= rotl32(x[5] + x[1], 7);
    x[13] ^= rotl32(x[9] + x[5], 9);
    x[1] ^= rotl32(x[13] + x[9], 13);
    x[5] ^= rotl32(x[1] + x[13], 18);
    x[14] ^= rotl32(x[10] + x[6], 7);
    x[2] ^= rotl32(x[14] + x[10], 9);
    x[6] ^= rotl32(x[2] + x[14], 13);
    x[10] ^= rotl32(x[6] + x[2], 18);
    x[3] ^= rotl32(x[15] + x[11], 7);
    x[7] ^= rotl32(x[3] + x[15], 9);
    x[11] ^= rotl32(x[7] + x[3], 13);
    x[15] ^= rotl32(x[11] + x[7], 18);
    x[1] ^= rotl32(x[0] + x[3], 7);
    x[2] ^= rotl32(x[1] + x[0], 9);
    x[3] ^= rotl32(x[2] + x[1], 13);
    x[0] ^= rotl32(x[3] + x[2], 18);
    x[6] ^= rotl32(x[5] + x[4], 7);
    x[7] ^= rotl32(x[6] + x[5], 9);
    x[4] ^= rotl32(x[7] + x[6], 13);
    x[5] ^= rotl32(x[4] + x[7], 18);
    x[11] ^= rotl32(x[10] + x[9], 7);
    x[8] ^= rotl32(x[11] + x[10], 9);
    x[9] ^= rotl32(x[8] + x[11], 13);
    x[10] ^= rotl32(x[9] + x[8], 18);
    x[12] ^= rotl32(x[15] + x[14], 7);
    x[13] ^= rotl32(x[12] + x[15], 9);
    x[14] ^= rotl32(x[13] + x[12], 13);
    x[15] ^= rotl32(x[14] + x[13], 18);
  }
  if (hs) {
    for (let i = 0; i < 4; i++) {
      st32(out, 4 * i, x[5 * i]);
      st32(out, 16 + 4 * i, x[6 + i]);
    }
  } else {
    for (let i = 0; i < 16; i++) st32(out, 4 * i, (x[i] + y[i]) >>> 0);
  }
}

function xsalsa20Xor(c, m, n, k) {
  const sub = new Uint8Array(32);
  salsaCore(sub, n.subarray(0, 16), k, SIGMA, true);
  const z = new Uint8Array(16);
  z.set(n.subarray(16, 24), 0);
  const blk = new Uint8Array(64);
  for (let i = 0; i < m.length; i += 64) {
    salsaCore(blk, z, sub, SIGMA, false);
    for (let j = 0; j < 64 && i + j < m.length; j++) c[i + j] = m[i + j] ^ blk[j];
    let u = 1;
    for (let j = 8; j < 16; j++) {
      u += z[j];
      z[j] = u & 255;
      u >>>= 8;
    }
  }
}

function add1305(h, c) {
  let u = 0;
  for (let j = 0; j < 17; j++) {
    u = (u + h[j] + c[j]) | 0;
    h[j] = u & 255;
    u >>= 8;
  }
}

function poly1305(out, m, k) {
  const r = new Uint32Array(17);
  const h = new Uint32Array(17);
  const c = new Uint32Array(17);
  const g = new Uint32Array(17);
  const clamp = [
    255, 255, 255, 15, 252, 255, 255, 15, 252, 255, 255, 15, 252, 255, 255, 15,
  ];
  for (let j = 0; j < 16; j++) r[j] = k[j] & clamp[j];

  for (let pos = 0; pos < m.length; pos += 16) {
    const l = Math.min(16, m.length - pos);
    for (let j = 0; j < 17; j++) c[j] = 0;
    for (let j = 0; j < l; j++) c[j] = m[pos + j];
    c[l] = 1;
    add1305(h, c);
    const hr = new Uint32Array(17);
    for (let i = 0; i < 17; i++) {
      let u = 0;
      for (let j = 0; j <= i; j++) u += h[j] * r[i - j];
      for (let j = i + 1; j < 17; j++) u += 320 * h[j] * r[i + 17 - j];
      hr[i] = u;
    }
    for (let i = 0; i < 17; i++) h[i] = hr[i];
    let uu = 0;
    for (let i = 0; i < 16; i++) {
      uu += h[i];
      h[i] = uu & 255;
      uu >>>= 8;
    }
    uu += h[16];
    h[16] = uu & 3;
    uu = 5 * (uu >>> 2);
    for (let i = 0; i < 16; i++) {
      uu += h[i];
      h[i] = uu & 255;
      uu >>>= 8;
    }
    h[16] += uu;
  }

  for (let j = 0; j < 17; j++) g[j] = h[j];
  add1305(h, MINUSP);
  const keepG = ((h[16] >>> 7) ^ 1) - 1;
  for (let j = 0; j < 16; j++) h[j] ^= keepG & (h[j] ^ g[j]);
  for (let j = 0; j < 16; j++) c[j] = k[j + 16];
  c[16] = 0;
  add1305(h, c);
  for (let j = 0; j < 16; j++) out[j] = h[j] & 255;
}

function generateVidLinkToken(tmdbId) {
  const key = Buffer.from(VIDLINK_KEY_HEX, 'hex');
  const nonce = new Uint8Array(24);
  const ts = Math.floor(Date.now() / 1000) + 480;
  const idBytes = Buffer.from(String(tmdbId));
  const msg = new Uint8Array(idBytes.length + 8);
  msg.set(idBytes, 0);
  const view = new DataView(msg.buffer);
  view.setUint32(idBytes.length, Math.floor(ts / 0x100000000), false);
  view.setUint32(idBytes.length + 4, ts >>> 0, false);

  const mPadded = new Uint8Array(32 + msg.length);
  mPadded.set(msg, 32);
  const cPadded = new Uint8Array(32 + msg.length);
  xsalsa20Xor(cPadded, mPadded, nonce, key);

  const mac = new Uint8Array(16);
  poly1305(mac, cPadded.subarray(32), cPadded.subarray(0, 32));

  return Buffer.concat([
    Buffer.from(nonce),
    Buffer.from(mac),
    Buffer.from(cPadded.subarray(32)),
  ]).toString('base64url');
}

async function fetchOpenSubtitles(imdbId, mediaType, season, episode) {
  if (!imdbId || !imdbId.startsWith('tt')) return [];
  const resource =
    mediaType === 'tv'
      ? `series/${encodeURIComponent(imdbId)}:${Math.max(1, season)}:${Math.max(1, episode)}`
      : `movie/${encodeURIComponent(imdbId)}`;
  try {
    const res = await fetch(`${OPENSUBTITLES_STREMIO}/subtitles/${resource}.json`);
    if (!res.ok) return [];
    const data = await res.json();
    const entries = Array.isArray(data?.subtitles) ? data.subtitles : [];
    const out = [];
    for (const e of entries) {
      if (!e?.url) continue;
      const lang = resolveSubtitleLanguage(e.lang, e.url);
      out.push({
        url: e.url,
        language: lang,
        label: e.subtitleFileName ? `${lang} (OpenSubs)` : lang,
        isDefault: lang === 'English',
      });
      if (out.length >= 25) break;
    }
    return normalizeSubtitleTracks(out);
  } catch {
    return [];
  }
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function decryptVidRockToken(b64Url) {
  const normalized = String(b64Url || '')
    .trim()
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const buf = Buffer.from(normalized, 'base64');
  if (buf.length < 28) return null;
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(buf.length - 16);
  const ct = buf.subarray(12, buf.length - 16);
  const decipher = crypto.createDecipheriv('aes-256-gcm', VIDROCK_KEY, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}

function canonicalStreamKey(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return `${u.hostname.toLowerCase()}${u.pathname}`;
  } catch {
    return rawUrl;
  }
}

async function resolveVidLinkProvider({ mediaType, tmdbId, season, episode }) {
  const token = generateVidLinkToken(tmdbId);
  const path =
    mediaType === 'tv'
      ? `/api/b/tv/${token}/${season}/${episode}?multiLang=1`
      : `/api/b/movie/${token}?multiLang=1`;

  const upstream = await fetchWithTimeout(
    `${VIDLINK_BASE}${path}`,
    {
      headers: {
        Accept: 'application/json',
        Origin: VIDLINK_HEADERS.Origin,
        Referer: VIDLINK_HEADERS.Referer,
        'User-Agent': USER_AGENT,
        'X-Playback-Environment': 'webkit',
      },
    },
    5500
  );

  const payload = upstream.ok ? await upstream.json().catch(() => null) : null;
  const streamInfo = payload?.stream;
  const streams = [];
  const subtitles = [];
  const seen = new Set();

  if (streamInfo && typeof streamInfo === 'object') {
    const playlist = typeof streamInfo.playlist === 'string' ? streamInfo.playlist : '';
    const stype = String(streamInfo.type || '').toLowerCase();
    const playlistHeaders =
      streamInfo.playlistHeaders && typeof streamInfo.playlistHeaders === 'object'
        ? streamInfo.playlistHeaders
        : {};
    const mergedHeaders = {
      ...VIDLINK_HEADERS,
      'User-Agent': USER_AGENT,
      ...playlistHeaders,
      ...(streamInfo.headers && typeof streamInfo.headers === 'object'
        ? streamInfo.headers
        : {}),
    };

    const vidlinkVerification = {
      matchedBy: 'tmdb_id',
      idType: 'tmdb',
      matchedId: String(tmdbId),
      upstreamEpisode: mediaType === 'tv' ? episode : null,
    };

    if (playlist && /^https?:\/\//i.test(playlist)) {
      const isDash = stype === 'dash' || /\.mpd(\?|$)/i.test(playlist);
      seen.add(playlist);
      streams.push({
        url: playlist,
        format: isDash ? 'dash' : 'hls',
        quality: 'Auto',
        provider: 'VidLink',
        server: `VidLink • ${String(payload?.sourceId || 'Auto')}`,
        headers: mergedHeaders,
        verification: vidlinkVerification,
        _rank: 100,
      });
    }

    const qualities =
      streamInfo.qualities && typeof streamInfo.qualities === 'object'
        ? streamInfo.qualities
        : {};
    const qualityScore = { '1080': 92, '720': 84, '480': 70, '360': 60 };
    for (const q of ['1080', '720', '480', '360', ...Object.keys(qualities)]) {
      const entry = qualities[q];
      const url = typeof entry?.url === 'string' ? entry.url : '';
      if (
        !url ||
        seen.has(url) ||
        entry?.requiresProxy ||
        /\.htm(l)?($|\?)/i.test(url)
      ) {
        continue;
      }
      seen.add(url);
      const isHls = stype === 'hls' || /\.m3u8(\?|$)/i.test(url);
      streams.push({
        url,
        format: isHls ? 'hls' : 'mp4',
        quality: `${q}p`,
        provider: 'VidLink',
        server: `VidLink • ${q}p`,
        headers: {
          ...VIDLINK_HEADERS,
          'User-Agent': USER_AGENT,
          ...(entry?.headers && typeof entry.headers === 'object' ? entry.headers : {}),
        },
        verification: vidlinkVerification,
        _rank: qualityScore[q] ?? 75,
      });
    }

    if (Array.isArray(streamInfo.captions)) {
      for (const cap of streamInfo.captions) {
        if (!cap?.url || typeof cap.url !== 'string') continue;
        const lang = resolveSubtitleLanguage(cap.language, cap.url);
        subtitles.push({
          url: cap.url,
          language: lang,
          label: cap.label || lang,
          isDefault: lang === 'English',
          headers: { ...VIDLINK_HEADERS },
        });
      }
    }
  }

  return { streams, subtitles };
}

async function resolveVidRockProvider({ mediaType, tmdbId, season, episode }) {
  const path =
    mediaType === 'tv'
      ? `/api/tv/${tmdbId}/${season}/${episode}`
      : `/api/movie/${tmdbId}`;

  const res = await fetchWithTimeout(
    `${VIDROCK_BASE}${path}`,
    {
      headers: {
        Accept: 'application/json',
        ...VIDROCK_HEADERS,
        'User-Agent': USER_AGENT,
      },
    },
    5000
  );
  if (!res.ok) return { streams: [], subtitles: [] };

  const json = await res.json().catch(() => null);
  if (!json || typeof json !== 'object') return { streams: [], subtitles: [] };

  const streams = [];
  const seenCanon = new Set();
  for (const [serverName, entry] of Object.entries(json)) {
    if (!entry || typeof entry !== 'object' || typeof entry.url !== 'string') continue;
    let decryptedUrl = null;
    try {
      decryptedUrl = decryptVidRockToken(entry.url);
    } catch {
      decryptedUrl = null;
    }
    if (!decryptedUrl || !/^https?:\/\//i.test(decryptedUrl)) continue;
    if (/\.htm(l)?($|\?)/i.test(decryptedUrl)) continue;

    const canon = canonicalStreamKey(decryptedUrl);
    if (seenCanon.has(canon)) continue;
    seenCanon.add(canon);

    const ftype = String(entry.type || '').toLowerCase();
    const isMp4 = ftype === 'mp4' || /\.mp4(\?|$)/i.test(decryptedUrl);
    const isDash = ftype === 'dash' || /\.mpd(\?|$)/i.test(decryptedUrl);

    streams.push({
      url: decryptedUrl,
      format: isDash ? 'dash' : isMp4 ? 'mp4' : 'hls',
      quality: 'HD',
      provider: 'VidRock',
      server: `VidRock • ${serverName}`,
      headers: {
        ...VIDROCK_HEADERS,
        'User-Agent': USER_AGENT,
      },
      verification: {
        matchedBy: 'tmdb_id',
        idType: 'tmdb',
        matchedId: String(tmdbId),
        upstreamEpisode: mediaType === 'tv' ? episode : null,
      },
      _rank: 88,
    });
  }

  return { streams, subtitles: [] };
}

const KISSKH_BASES = [
  'https://kisskh.co',
  'https://kisskh.ovh',
  'https://kisskh.do',
];

function normalizeTitleTokens(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function scoreTitleMatch(queryTitle, candidateTitle) {
  const qTokens = normalizeTitleTokens(queryTitle);
  const cTokens = normalizeTitleTokens(candidateTitle);
  if (qTokens.length === 0 || cTokens.length === 0) return 0;
  const qJoined = qTokens.join(' ');
  const cJoined = cTokens.join(' ');
  if (qJoined === cJoined) return 100;
  if (cJoined.includes(qJoined) || qJoined.includes(cJoined)) return 88;
  const cSet = new Set(cTokens);
  let hits = 0;
  for (const t of qTokens) {
    if (cSet.has(t)) hits += 1;
  }
  return Math.round((hits / Math.max(qTokens.length, cTokens.length)) * 85);
}

async function resolveKissKHProvider({ title, episode }) {
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) return { streams: [], subtitles: [] };

  for (const base of KISSKH_BASES) {
    try {
      const hdrs = {
        Accept: 'application/json',
        Referer: `${base}/`,
        Origin: base,
        'User-Agent': USER_AGENT,
      };
      const searchRes = await fetchWithTimeout(
        `${base}/api/DramaList/Search?q=${encodeURIComponent(cleanTitle)}&type=0`,
        { headers: hdrs },
        3200
      );
      if (!searchRes.ok) continue;
      const list = await searchRes.json().catch(() => null);
      if (!Array.isArray(list) || list.length === 0) continue;

      let best = null;
      let bestScore = 0;
      for (const item of list) {
        if (!item?.id || !item?.title) continue;
        const sc = scoreTitleMatch(cleanTitle, item.title);
        if (sc > bestScore) {
          bestScore = sc;
          best = item;
        }
      }
      if (!best || bestScore < 45) continue;

      const detailRes = await fetchWithTimeout(
        `${base}/api/DramaList/Drama/${best.id}?isq=false`,
        { headers: hdrs },
        3200
      );
      if (!detailRes.ok) continue;
      const detail = await detailRes.json().catch(() => null);
      const episodes = Array.isArray(detail?.episodes) ? detail.episodes : [];
      const epMatch =
        episodes.find((ep) => Number(ep?.number) === episode) ??
        episodes.find((ep) => Math.floor(Number(ep?.number)) === episode);
      if (!epMatch?.id) continue;

      const [videoRes, subRes] = await Promise.all([
        fetchWithTimeout(
          `${base}/api/DramaList/Episode/${epMatch.id}.png?err=false&ts=&time=`,
          { headers: hdrs },
          3200
        ),
        fetchWithTimeout(`${base}/api/Sub/${epMatch.id}`, { headers: hdrs }, 2600).catch(
          () => null
        ),
      ]);

      const videoJson = videoRes.ok ? await videoRes.json().catch(() => null) : null;
      const streamUrl =
        typeof videoJson?.Video === 'string' && /^https?:\/\//i.test(videoJson.Video)
          ? videoJson.Video
          : null;
      if (!streamUrl) continue;

      const isMp4 = /\.mp4(\?|$)/i.test(streamUrl);
      const streams = [
        {
          url: streamUrl,
          format: isMp4 ? 'mp4' : 'hls',
          quality: 'HD',
          provider: 'KissKH',
          server: 'KissKH • Direct',
          headers: {
            Referer: `${base}/`,
            Origin: base,
            'User-Agent': USER_AGENT,
          },
          verification: {
            matchedBy: 'title_match',
            matchedTitle: String(best.title),
            similarityPct: bestScore,
            upstreamEpisode: Number(epMatch.number) || episode,
          },
          _rank: 96,
        },
      ];

      const subtitles = [];
      if (subRes && subRes.ok) {
        const subJson = await subRes.json().catch(() => null);
        if (Array.isArray(subJson)) {
          for (const s of subJson) {
            if (!s?.src || typeof s.src !== 'string') continue;
            const lang = resolveSubtitleLanguage(s.label, s.src);
            subtitles.push({
              url: s.src,
              language: lang,
              label: s.label || lang,
              isDefault: lang === 'English',
              headers: { Referer: `${base}/` },
            });
          }
        }
      }

      return { streams, subtitles };
    } catch {
      // Try next KissKH mirror
    }
  }

  return { streams: [], subtitles: [] };
}

const KIVARO_BASE = 'https://kivaro.to';
const DRAMAVIBE_EMBED_ORIGIN = 'https://catalog.dramavibe.cfd';

async function resolveKivaroProvider({ title, episode }) {
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) return { streams: [], subtitles: [] };

  try {
    const searchUrl = `${KIVARO_BASE}/explore?q=${encodeURIComponent(cleanTitle)}&face=drama`;
    const searchRes = await fetchWithTimeout(
      searchUrl,
      { headers: { Accept: 'text/html', 'User-Agent': USER_AGENT } },
      3500
    );
    if (!searchRes.ok) return { streams: [], subtitles: [] };
    const searchHtml = await searchRes.text();

    const cardRe =
      /<a\s+href="(https:\/\/kivaro\.to\/Drama\/[^"]+)"[^>]*class="card__title"[^>]*title="([^"]+)"/gi;
    let bestUrl = null;
    let bestTitle = null;
    let bestScore = 0;
    let match;
    while ((match = cardRe.exec(searchHtml)) !== null) {
      const candidateUrl = match[1];
      const candidateTitle = match[2]
        .replace(/&amp;/g, '&')
        .replace(/&#039;/g, "'")
        .replace(/&quot;/g, '"');
      const sc = scoreTitleMatch(cleanTitle, candidateTitle);
      if (sc > bestScore) {
        bestScore = sc;
        bestUrl = candidateUrl;
        bestTitle = candidateTitle;
      }
    }
    if (!bestUrl || bestScore < 75) return { streams: [], subtitles: [] };

    const dramaRes = await fetchWithTimeout(
      bestUrl,
      { headers: { Accept: 'text/html', Referer: `${KIVARO_BASE}/`, 'User-Agent': USER_AGENT } },
      3500
    );
    if (!dramaRes.ok) return { streams: [], subtitles: [] };
    const dramaHtml = await dramaRes.text();

    const epNum = Math.max(1, Number.parseInt(String(episode || 1), 10) || 1);
    const epPattern = new RegExp(
      `"${epNum}"\\s*:\\s*\\{[^}]*?"video_url"\\s*:\\s*"([^"]+)"`,
      'i'
    );
    const epMatch = dramaHtml.match(epPattern);
    if (!epMatch) return { streams: [], subtitles: [] };

    const embedUrl = epMatch[1].replace(/\\\//g, '/');
    const epIdMatch = embedUrl.match(/[?&]episode=(\d+)/);
    if (!epIdMatch) return { streams: [], subtitles: [] };
    const epId = epIdMatch[1];

    const embedRes = await fetchWithTimeout(
      embedUrl,
      { headers: { Accept: 'text/html', Referer: `${KIVARO_BASE}/`, 'User-Agent': USER_AGENT } },
      3200
    );
    const embedHtml = embedRes.ok ? await embedRes.text() : '';
    const subApiMatch = embedHtml.match(/var\s+subApi\s*=\s*"([^"]+)"/);
    const subApiUrl = subApiMatch ? subApiMatch[1].replace(/\\\//g, '/') : null;

    const [srcRes, subRes] = await Promise.all([
      fetchWithTimeout(
        `${DRAMAVIBE_EMBED_ORIGIN}/player_source.php?episode=${epId}`,
        {
          headers: {
            Accept: 'application/json',
            Referer: embedUrl,
            Origin: DRAMAVIBE_EMBED_ORIGIN,
            'User-Agent': USER_AGENT,
          },
        },
        3200
      ),
      subApiUrl
        ? fetchWithTimeout(
            subApiUrl,
            {
              headers: {
                Accept: 'application/json',
                Referer: `${DRAMAVIBE_EMBED_ORIGIN}/`,
                'User-Agent': USER_AGENT,
              },
            },
            2500
          ).catch(() => null)
        : Promise.resolve(null),
    ]);

    if (!srcRes.ok) return { streams: [], subtitles: [] };
    const srcJson = await srcRes.json().catch(() => null);
    if (!srcJson || !srcJson.ok) return { streams: [], subtitles: [] };

    const rawList = Array.isArray(srcJson.list)
      ? srcJson.list
      : typeof srcJson.src === 'string'
        ? [srcJson.src]
        : [];
    const streams = [];
    const seen = new Set();
    rawList.forEach((streamUrl, idx) => {
      if (typeof streamUrl !== 'string' || !/^https?:\/\//i.test(streamUrl)) return;
      if (seen.has(streamUrl)) return;
      seen.add(streamUrl);
      streams.push({
        url: streamUrl,
        format: /\.mp4(\?|$)/i.test(streamUrl) ? 'mp4' : 'hls',
        quality: 'HD',
        provider: 'Kivaro',
        server: `Kivaro • Mirror ${idx + 1}`,
        headers: {
          Referer: `${DRAMAVIBE_EMBED_ORIGIN}/`,
          Origin: DRAMAVIBE_EMBED_ORIGIN,
          'User-Agent': USER_AGENT,
        },
        verification: {
          matchedBy: bestScore >= 98 ? 'alias_exact' : 'alias_fuzzy',
          matchedId: bestUrl,
          upstreamTitle: bestTitle || undefined,
          similarityPct: bestScore,
          upstreamEpisode: epNum,
        },
        _rank: 97 - idx,
      });
    });

    const subtitles = [];
    if (subRes && subRes.ok) {
      const subJson = await subRes.json().catch(() => null);
      if (Array.isArray(subJson)) {
        for (const s of subJson) {
          const subUrl =
            typeof s?.url === 'string'
              ? s.url
              : Array.isArray(s?.urls) && typeof s.urls[0] === 'string'
                ? s.urls[0]
                : null;
          if (!subUrl) continue;
          const lang = resolveSubtitleLanguage(s.lang, subUrl);
          subtitles.push({
            url: subUrl,
            language: lang,
            label: lang,
            isDefault: lang === 'English',
            headers: { Referer: `${DRAMAVIBE_EMBED_ORIGIN}/` },
          });
        }
      }
    }

    return { streams, subtitles };
  } catch {
    return { streams: [], subtitles: [] };
  }
}

const DRAMAHQ_BASE = 'https://dramahq.to';

function slugifyDramaTitle(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

async function resolveDramaHQProvider({ mediaType, tmdbId, title, season = 1, episode = 1 }) {
  const slug = slugifyDramaTitle(title);
  if (!slug) return { streams: [], subtitles: [] };

  try {
    const pageUrl =
      mediaType === 'tv'
        ? `${DRAMAHQ_BASE}/watch/drama/${slug}/season-${season}/episode-${episode}`
        : `${DRAMAHQ_BASE}/watch/movie/${slug}`;
    const res = await fetchWithTimeout(
      pageUrl,
      { headers: { Accept: 'text/html', 'User-Agent': USER_AGENT } },
      4000
    );
    if (!res.ok) return { streams: [], subtitles: [] };
    const html = await res.text();

    const match = html.match(/<script id="dhq-initial-data"[^>]*>([\s\S]*?)<\/script>/);
    if (!match) return { streams: [], subtitles: [] };
    const data = JSON.parse(match[1]);
    const pageTmdbId = Number.parseInt(String(data?.tmdbId || data?.warmPayload?.tmdbId || '0'), 10);
    if (pageTmdbId > 0 && tmdbId > 0 && pageTmdbId !== tmdbId) {
      return { streams: [], subtitles: [] };
    }

    const wp = data?.warmPayload;
    if (!wp || !Array.isArray(wp.audioLanguageGroups)) {
      return { streams: [], subtitles: [] };
    }

    const candidateMirrors = [];
    for (const grp of wp.audioLanguageGroups) {
      const langLabel = grp?.label || 'Original';
      for (const srv of grp?.servers || []) {
        const directUrl = srv?.directCdnUrl;
        if (typeof directUrl !== 'string' || !/^https?:\/\//i.test(directUrl)) continue;
        const serverName = srv?.server || srv?.providerId || 'Mirror';
        const qLabel =
          Array.isArray(srv?.qualities) && srv.qualities[0]?.quality
            ? String(srv.qualities[0].quality)
            : 'HD';
        candidateMirrors.push({
          url: directUrl,
          format: srv?.format === 'dash' || /\.mpd(\?|$)/i.test(directUrl) ? 'dash' : 'hls',
          quality: qLabel,
          provider: 'DramaHQ',
          server: `DramaHQ • ${serverName} (${langLabel})`,
          headers: {
            Referer: `${DRAMAHQ_BASE}/`,
            Origin: DRAMAHQ_BASE,
            'User-Agent': USER_AGENT,
          },
          verification: {
            matchedBy: 'tmdb_id',
            idType: 'tmdb',
            matchedId: String(pageTmdbId || tmdbId),
            upstreamTitle: wp?.title || data?.detail?.title || undefined,
            upstreamEpisode: mediaType === 'tv' ? episode : null,
          },
          _rank: srv?.providerId === 'kisskh' ? 96 : 90,
        });
      }
    }

    // Filter out CDN mirrors that return 403/404 directly (e.g. Akamai/MovieBox IP-locked links)
    const checked = await Promise.all(
      candidateMirrors.map(async (m) => {
        const probe = await probeMirrorHealth(m);
        return probe.ok ? m : null;
      })
    );
    const streams = checked.filter(Boolean);

    const subtitles = [];
    const seenSub = new Set();
    for (const sub of wp.subtitleTracks || []) {
      const rawSubUrl = sub?.url || sub?.src;
      if (typeof rawSubUrl !== 'string') continue;
      let resolvedSubUrl = rawSubUrl;
      const wrappedMatch = rawSubUrl.match(/[?&]url=([^&]+)/);
      if (wrappedMatch) {
        try {
          resolvedSubUrl = decodeURIComponent(wrappedMatch[1]);
        } catch {
          // keep raw
        }
      } else if (rawSubUrl.startsWith('/')) {
        resolvedSubUrl = `${DRAMAHQ_BASE}${rawSubUrl}`;
      }
      if (!/^https?:\/\//i.test(resolvedSubUrl) || seenSub.has(resolvedSubUrl)) continue;
      seenSub.add(resolvedSubUrl);
      const lang = resolveSubtitleLanguage(sub?.label || sub?.language, resolvedSubUrl);
      subtitles.push({
        url: resolvedSubUrl,
        language: lang,
        label: sub?.label || lang,
        isDefault: Boolean(sub?.default) || lang === 'English',
      });
    }

    return { streams, subtitles };
  } catch {
    return { streams: [], subtitles: [] };
  }
}

const ANIMESALT_WEB = 'https://animesalt.pw';
const ANIMESALT_API = 'https://animesalt.streamindia.co.in/api';
const RAVOK_BASE = 'https://ravok.buzz';

function buildAnimeSaltSlugs(titles) {
  const slugs = new Set();
  for (const raw of titles) {
    const s = slugifyDramaTitle(raw);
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
  return [...slugs].slice(0, 4);
}

async function resolveRavokHash(hash) {
  if (!hash) return null;
  const body = `hash=${encodeURIComponent(hash)}&r=${encodeURIComponent(`${ANIMESALT_WEB}/`)}`;
  const res = await fetchWithTimeout(
    `${RAVOK_BASE}/player/index.php?data=${encodeURIComponent(hash)}&do=getVideo`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Requested-With': 'XMLHttpRequest',
        Origin: RAVOK_BASE,
        Referer: `${RAVOK_BASE}/video/${hash}`,
        'User-Agent': USER_AGENT,
      },
      body,
    },
    3500
  );
  if (!res.ok) return null;
  const json = await res.json().catch(() => null);
  const url =
    typeof json?.videoSource === 'string' && json.videoSource
      ? json.videoSource
      : typeof json?.securedLink === 'string' && json.securedLink
        ? json.securedLink
        : null;
  return url && /^https?:\/\//i.test(url) ? url : null;
}

async function resolveAnimeSaltProvider({ mediaType, title, season = 1, episode = 1 }) {
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) return { streams: [], subtitles: [] };

  try {
    let ravokHash = null;
    let matchedId = cleanTitle;
    let upstreamTitle = cleanTitle;

    if (mediaType === 'tv') {
      const slugs = buildAnimeSaltSlugs([cleanTitle]);
      const pages = await Promise.all(
        slugs.map(async (s) => {
          const pageUrl = `${ANIMESALT_WEB}/episode/${s}-${season}x${episode}/`;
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
      if (hit) {
        ravokHash = hit.hash;
        matchedId = hit.pageUrl;
      }
    } else {
      const searchRes = await fetchWithTimeout(
        `${ANIMESALT_API}/search?q=${encodeURIComponent(cleanTitle)}`,
        {
          headers: {
            Accept: 'application/json',
            Origin: 'https://toonplay.in',
            Referer: 'https://toonplay.in/',
            'User-Agent': USER_AGENT,
          },
        },
        3500
      );
      if (searchRes.ok) {
        const searchJson = await searchRes.json().catch(() => null);
        const list = Array.isArray(searchJson?.data) ? searchJson.data : [];
        let best = null;
        let bestScore = 0;
        for (const item of list) {
          if (item?.type !== 'movie' || !item?.id || !item?.title) continue;
          const sc = scoreTitleMatch(cleanTitle, item.title);
          if (sc > bestScore) {
            bestScore = sc;
            best = item;
          }
        }
        if (best && bestScore >= 70) {
          const infoRes = await fetchWithTimeout(
            `${ANIMESALT_API}/info?id=${encodeURIComponent(best.id)}`,
            {
              headers: {
                Accept: 'application/json',
                Origin: 'https://toonplay.in',
                Referer: 'https://toonplay.in/',
                'User-Agent': USER_AGENT,
              },
            },
            3500
          );
          if (infoRes.ok) {
            const infoJson = await infoRes.json().catch(() => null);
            const servers = infoJson?.anime?.watchServers || [];
            for (const srv of servers) {
              const m = String(srv?.url || '').match(/https:\/\/ravok\.buzz\/video\/([a-f0-9]+)/i);
              if (m) {
                ravokHash = m[1];
                matchedId = String(best.id);
                upstreamTitle = String(best.title);
                break;
              }
            }
          }
        }
      }
    }

    if (!ravokHash) return { streams: [], subtitles: [] };
    const streamUrl = await resolveRavokHash(ravokHash);
    if (!streamUrl) return { streams: [], subtitles: [] };

    return {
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
            matchedId,
            upstreamTitle,
            upstreamEpisode: mediaType === 'tv' ? episode : null,
          },
          _rank: 93,
        },
      ],
      subtitles: [],
    };
  } catch {
    return { streams: [], subtitles: [] };
  }
}

async function probeMirrorHealth(stream) {
  const start = Date.now();
  try {
    const hdrs = { ...(stream.headers || {}) };
    if (stream.format === 'mp4') hdrs.Range = 'bytes=0-1024';
    const r = await fetchWithTimeout(stream.url, { headers: hdrs }, 2200);
    if (!r.ok && r.status !== 206) {
      return { ok: false, latencyMs: 9999 };
    }
    if (stream.format === 'mp4') {
      return { ok: true, latencyMs: Date.now() - start };
    }
    const text = await r.text();
    const valid =
      text.includes('#EXTM3U') ||
      text.includes('<MPD') ||
      /\.m3u8|\.ts|\.m4s/i.test(text);
    return { ok: valid, latencyMs: Date.now() - start };
  } catch {
    return { ok: false, latencyMs: 9999 };
  }
}

async function probeAndRankMirrors(candidates) {
  const deduped = [];
  const seen = new Set();
  for (const s of candidates) {
    const canon = canonicalStreamKey(s.url);
    if (seen.has(canon)) continue;
    seen.add(canon);
    deduped.push(s);
  }
  if (deduped.length === 0) return [];

  const checks = await Promise.all(
    deduped.slice(0, 10).map(async (stream) => ({
      stream,
      probe: await probeMirrorHealth(stream),
    }))
  );

  const healthy = checks
    .filter((c) => c.probe.ok)
    .sort((a, b) => {
      const rankDiff = (b.stream._rank || 0) - (a.stream._rank || 0);
      if (rankDiff !== 0) return rankDiff;
      return a.probe.latencyMs - b.probe.latencyMs;
    })
    .map(({ stream: { _rank, ...clean } }) => clean);

  if (healthy.length > 0) return healthy;

  // Fallback to unverified candidates if CDN blocks serverless probe IP
  return deduped
    .sort((a, b) => (b._rank || 0) - (a._rank || 0))
    .map(({ _rank, ...clean }) => clean);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const mediaType = req.query?.mediaType === 'tv' ? 'tv' : 'movie';
  const tmdbId = Number.parseInt(String(req.query?.tmdbId || '0'), 10);
  const imdbId = typeof req.query?.imdbId === 'string' ? req.query.imdbId.trim() : '';
  const title = typeof req.query?.title === 'string' ? req.query.title.trim() : '';
  const isKDrama = req.query?.isKDrama === '1' || req.query?.isKDrama === 'true';
  const season = Math.max(1, Number.parseInt(String(req.query?.season || '1'), 10) || 1);
  const episode = Math.max(
    1,
    Number.parseInt(String(req.query?.episode || '1'), 10) || 1
  );

  if (!tmdbId || tmdbId <= 0) {
    return res.status(400).json({ error: 'Missing valid tmdbId query parameter.' });
  }

  try {
    const [vidLinkRes, vidRockRes, kissKhRes, kivaroRes, dramaHqRes, animeSaltRes, openSubRes] =
      await Promise.allSettled([
        resolveVidLinkProvider({ mediaType, tmdbId, season, episode }),
        resolveVidRockProvider({ mediaType, tmdbId, season, episode }),
        title
          ? resolveKissKHProvider({ title, episode })
          : Promise.resolve({ streams: [], subtitles: [] }),
        title
          ? resolveKivaroProvider({ title, episode })
          : Promise.resolve({ streams: [], subtitles: [] }),
        title
          ? resolveDramaHQProvider({ mediaType, tmdbId, title, season, episode })
          : Promise.resolve({ streams: [], subtitles: [] }),
        title
          ? resolveAnimeSaltProvider({ mediaType, title, season, episode })
          : Promise.resolve({ streams: [], subtitles: [] }),
        imdbId ? fetchOpenSubtitles(imdbId, mediaType, season, episode) : Promise.resolve([]),
      ]);

    const rawStreams = [];
    const subtitles = [];
    const seenSubUrls = new Set();

    for (const settled of [
      kivaroRes,
      dramaHqRes,
      animeSaltRes,
      kissKhRes,
      vidLinkRes,
      vidRockRes,
    ]) {
      if (settled.status !== 'fulfilled' || !settled.value) continue;
      rawStreams.push(...settled.value.streams);
      for (const sub of settled.value.subtitles) {
        if (!seenSubUrls.has(sub.url)) {
          seenSubUrls.add(sub.url);
          subtitles.push(sub);
        }
      }
    }

    if (openSubRes.status === 'fulfilled' && Array.isArray(openSubRes.value)) {
      for (const sub of openSubRes.value) {
        if (!seenSubUrls.has(sub.url)) {
          seenSubUrls.add(sub.url);
          subtitles.push(sub);
        }
      }
    }

    const streams = await probeAndRankMirrors(rawStreams);

    const providerStatuses = [
      ...(title
        ? [
            {
              provider: 'Kivaro',
              status:
                kivaroRes.status === 'rejected'
                  ? 'error'
                  : streams.some((s) => s.provider === 'Kivaro')
                    ? 'ready'
                    : 'empty',
              mirrorCount: streams.filter((s) => s.provider === 'Kivaro').length,
              healthyCount: streams.filter(
                (s) => s.provider === 'Kivaro' && s.probeOk !== false
              ).length,
            },
            {
              provider: 'DramaHQ',
              status:
                dramaHqRes.status === 'rejected'
                  ? 'error'
                  : streams.some((s) => s.provider === 'DramaHQ')
                    ? 'ready'
                    : 'empty',
              mirrorCount: streams.filter((s) => s.provider === 'DramaHQ').length,
              healthyCount: streams.filter(
                (s) => s.provider === 'DramaHQ' && s.probeOk !== false
              ).length,
            },
            {
              provider: 'AnimeSalt',
              status:
                animeSaltRes.status === 'rejected'
                  ? 'error'
                  : streams.some((s) => s.provider === 'AnimeSalt')
                    ? 'ready'
                    : 'empty',
              mirrorCount: streams.filter((s) => s.provider === 'AnimeSalt').length,
              healthyCount: streams.filter(
                (s) => s.provider === 'AnimeSalt' && s.probeOk !== false
              ).length,
            },
            {
              provider: 'KissKH',
              status:
                kissKhRes.status === 'rejected'
                  ? 'error'
                  : streams.some((s) => s.provider === 'KissKH')
                    ? 'ready'
                    : 'empty',
              mirrorCount: streams.filter((s) => s.provider === 'KissKH').length,
              healthyCount: streams.filter(
                (s) => s.provider === 'KissKH' && s.probeOk !== false
              ).length,
            },
          ]
        : []),
      {
        provider: 'VidLink',
        status:
          vidLinkRes.status === 'rejected'
            ? 'error'
            : streams.some((s) => s.provider === 'VidLink')
              ? 'ready'
              : 'empty',
        mirrorCount: streams.filter((s) => s.provider === 'VidLink').length,
        healthyCount: streams.filter(
          (s) => s.provider === 'VidLink' && s.probeOk !== false
        ).length,
      },
      {
        provider: 'VidRock',
        status:
          vidRockRes.status === 'rejected'
            ? 'error'
            : streams.some((s) => s.provider === 'VidRock')
              ? 'ready'
              : 'empty',
        mirrorCount: streams.filter((s) => s.provider === 'VidRock').length,
        healthyCount: streams.filter(
          (s) => s.provider === 'VidRock' && s.probeOk !== false
        ).length,
      },
    ];

    if (streams.length === 0) {
      return res.status(404).json({ error: 'No direct streams found.', providerStatuses });
    }

    return res.status(200).json({
      streams,
      subtitles: normalizeSubtitleTracks(subtitles),
      providerStatuses,
    });
  } catch (err) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to resolve media streams.',
    });
  }
}
