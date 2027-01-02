import type {
  ImaxDirectStream,
  ImaxProviderStatus,
  ImaxStreamBundle,
  ImaxSubtitleTrack,
} from '@/api/anilist';
import { resolveAnimeSaltStreams } from '@/api/animesalt';
import { resolveHindiLinks4uStreams } from '@/api/hindilinks4u';
import { resolveToonStreamStreams } from '@/api/toonstream';
import { getImdbRating } from '@/api/getProviders';
import { decryptAes256GcmBase64Url, hexToUint8Array } from '@/utils/aesGcm';
import { getDevAuthBaseUrl } from '@/utils/developerAuth';
import {
  normalizeSubtitleTracks,
  resolveSubtitleLanguage,
} from '@/utils/subtitleTracks';
import {
  consumePrefetch,
  getMediaPrefetchKey,
  hasPrefetch,
  registerPrefetch,
} from '@/utils/streamPrefetch';

// Public XSalsa20-Poly1305 key embedded in VidLink's player JS (ported from autoflix-cli goldenms.py)
const VIDLINK_KEY_HEX =
  'c75136c5668bbfe65a7ecad431a745db68b5f381555b38d8f6c699449cf11fcd';
const VIDLINK_BASE = 'https://vidlink.pro';
const VIDROCK_BASE = 'https://vidrock.net';
const VIDROCK_KEY_BYTES = hexToUint8Array(
  '7f3e9c2a8b5d1f4e6a9c3b7d2e5f8a1c4b6d9e2f5a8c1b4d7e9f2a5c8b1d4e7f'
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

const SIGMA = new Uint8Array([
  101, 120, 112, 97, 110, 100, 32, 51, 50, 45, 98, 121, 116, 101, 32, 107,
]);
const MINUSP = [5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 252];
const B64URL =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function asciiBytes(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    out[i] = str.charCodeAt(i) & 0xff;
  }
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64URL[b0 >> 2];
    out += B64URL[((b0 & 3) << 4) | (b1 >> 4)];
    if (i + 1 < bytes.length) out += B64URL[((b1 & 15) << 2) | (b2 >> 6)];
    if (i + 2 < bytes.length) out += B64URL[b2 & 63];
  }
  return out;
}

function rotl32(v: number, c: number): number {
  return ((v << c) | (v >>> (32 - c))) >>> 0;
}

function ld32(x: Uint8Array, i: number): number {
  return (x[i] | (x[i + 1] << 8) | (x[i + 2] << 16) | (x[i + 3] << 24)) >>> 0;
}

function st32(x: Uint8Array, i: number, u: number): void {
  x[i] = u & 255;
  x[i + 1] = (u >>> 8) & 255;
  x[i + 2] = (u >>> 16) & 255;
  x[i + 3] = (u >>> 24) & 255;
}

function salsaCore(
  out: Uint8Array,
  inp: Uint8Array,
  k: Uint8Array,
  c: Uint8Array,
  hsalsa: boolean
): void {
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
  if (hsalsa) {
    for (let i = 0; i < 4; i++) {
      st32(out, 4 * i, x[5 * i]);
      st32(out, 16 + 4 * i, x[6 + i]);
    }
  } else {
    for (let i = 0; i < 16; i++) st32(out, 4 * i, (x[i] + y[i]) >>> 0);
  }
}

function xsalsa20Xor(
  c: Uint8Array,
  m: Uint8Array,
  n: Uint8Array,
  k: Uint8Array
): void {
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

function add1305(h: Uint32Array, c: number[] | Uint32Array): void {
  let u = 0;
  for (let j = 0; j < 17; j++) {
    u = (u + h[j] + c[j]) | 0;
    h[j] = u & 255;
    u >>= 8;
  }
}

function poly1305(out: Uint8Array, m: Uint8Array, k: Uint8Array): void {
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

export function generateVidLinkToken(tmdbId: number | string): string {
  const key = hexToBytes(VIDLINK_KEY_HEX);
  const nonce = new Uint8Array(24);
  const ts = Math.floor(Date.now() / 1000) + 480;
  const idBytes = asciiBytes(String(tmdbId));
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

  const full = new Uint8Array(24 + 16 + msg.length);
  full.set(nonce, 0);
  full.set(mac, 24);
  full.set(cPadded.subarray(32), 40);
  return toBase64Url(full);
}

async function fetchOpenSubtitlesStremio(params: {
  imdbId?: string | null;
  mediaType: 'movie' | 'tv';
  season?: number;
  episode?: number;
}): Promise<ImaxSubtitleTrack[]> {
  const imdb = (params.imdbId || '').trim();
  if (!imdb.startsWith('tt')) return [];
  const resource =
    params.mediaType === 'tv'
      ? `series/${encodeURIComponent(imdb)}:${Math.max(1, params.season || 1)}:${Math.max(1, params.episode || 1)}`
      : `movie/${encodeURIComponent(imdb)}`;

  try {
    const res = await fetch(`${OPENSUBTITLES_STREMIO}/subtitles/${resource}.json`);
    if (!res.ok) return [];
    const data = await res.json();
    const entries: any[] = Array.isArray(data?.subtitles) ? data.subtitles : [];
    const tracks: ImaxSubtitleTrack[] = [];
    const seen = new Set<string>();
    for (const e of entries) {
      if (!e?.url || typeof e.url !== 'string') continue;
      const label = resolveSubtitleLanguage(e.lang, e.url);
      const key = `${label}:${e.url}`;
      if (seen.has(key)) continue;
      seen.add(key);
      tracks.push({
        url: e.url,
        language: label,
        label: e.subtitleFileName ? `${label} (OpenSubs)` : label,
        isDefault: label === 'English',
      });
      if (tracks.length >= 25) break;
    }
    return normalizeSubtitleTracks(tracks);
  } catch {
    return [];
  }
}

type RankedStream = ImaxDirectStream & { _rank?: number };

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 5000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function canonicalStreamKey(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    return `${u.hostname.toLowerCase()}${u.pathname}`;
  } catch {
    return rawUrl;
  }
}

async function resolveVidLinkStreams(params: {
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  season?: number;
  episode?: number;
}): Promise<{ streams: RankedStream[]; subtitles: ImaxSubtitleTrack[] }> {
  const token = generateVidLinkToken(params.tmdbId);
  const path =
    params.mediaType === 'tv'
      ? `/api/b/tv/${token}/${Math.max(1, params.season || 1)}/${Math.max(1, params.episode || 1)}?multiLang=1`
      : `/api/b/movie/${token}?multiLang=1`;

  const res = await fetchWithTimeout(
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

  const payload = res.ok ? await res.json().catch(() => null) : null;
  const streamInfo = payload?.stream;
  const streams: RankedStream[] = [];
  const subtitles: ImaxSubtitleTrack[] = [];
  const seenUrls = new Set<string>();

  if (streamInfo && typeof streamInfo === 'object') {
    const playlist = typeof streamInfo.playlist === 'string' ? streamInfo.playlist : '';
    const stype = String(streamInfo.type || '').toLowerCase();
    const playlistHeaders =
      streamInfo.playlistHeaders && typeof streamInfo.playlistHeaders === 'object'
        ? streamInfo.playlistHeaders
        : {};
    const mergedHeaders: Record<string, string> = {
      ...VIDLINK_HEADERS,
      'User-Agent': USER_AGENT,
      ...playlistHeaders,
      ...(streamInfo.headers && typeof streamInfo.headers === 'object'
        ? streamInfo.headers
        : {}),
    };

    const vidlinkVerification = {
      matchedBy: 'tmdb_id' as const,
      idType: 'tmdb' as const,
      matchedId: String(params.tmdbId),
      upstreamEpisode: params.mediaType === 'tv' ? Math.max(1, params.episode || 1) : null,
    };

    if (playlist && /^https?:\/\//i.test(playlist)) {
      const isDash = stype === 'dash' || /\.mpd(\?|$)/i.test(playlist);
      seenUrls.add(playlist);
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
    const qualityScore: Record<string, number> = {
      '1080': 92,
      '720': 84,
      '480': 70,
      '360': 60,
    };
    for (const q of ['1080', '720', '480', '360', ...Object.keys(qualities)]) {
      const entry = qualities[q];
      const url = typeof entry?.url === 'string' ? entry.url : '';
      if (
        !url ||
        seenUrls.has(url) ||
        entry?.requiresProxy ||
        /\.htm(l)?($|\?)/i.test(url)
      ) {
        continue;
      }
      seenUrls.add(url);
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

async function resolveVidRockStreams(params: {
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  season?: number;
  episode?: number;
}): Promise<{ streams: RankedStream[]; subtitles: ImaxSubtitleTrack[] }> {
  const path =
    params.mediaType === 'tv'
      ? `/api/tv/${params.tmdbId}/${Math.max(1, params.season || 1)}/${Math.max(1, params.episode || 1)}`
      : `/api/movie/${params.tmdbId}`;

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

  const streams: RankedStream[] = [];
  const seenCanon = new Set<string>();
  for (const [serverName, rawEntry] of Object.entries(json)) {
    const entry = rawEntry as { url?: unknown; type?: unknown } | null;
    if (!entry || typeof entry !== 'object' || typeof entry.url !== 'string') continue;
    const decryptedUrl = decryptAes256GcmBase64Url(entry.url, VIDROCK_KEY_BYTES);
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
        matchedId: String(params.tmdbId),
        upstreamEpisode: params.mediaType === 'tv' ? Math.max(1, params.episode || 1) : null,
      },
      _rank: 88,
    });
  }

  return { streams, subtitles: [] };
}

const KIVARO_BASE = 'https://kivaro.to';
const DRAMAVIBE_EMBED_ORIGIN = 'https://catalog.dramavibe.cfd';

function normalizeTitleTokens(raw: string): string[] {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function scoreTitleMatch(queryTitle: string, candidateTitle: string): number {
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

async function resolveKivaroStreams(params: {
  title?: string;
  episode?: number;
}): Promise<{ streams: RankedStream[]; subtitles: ImaxSubtitleTrack[] }> {
  const cleanTitle = String(params.title || '').trim();
  if (!cleanTitle) return { streams: [], subtitles: [] };

  try {
    const searchUrl = `${KIVARO_BASE}/explore?q=${encodeURIComponent(cleanTitle)}&face=drama`;
    const searchRes = await fetchWithTimeout(
      searchUrl,
      { headers: { Accept: 'text/html', 'User-Agent': USER_AGENT } },
      4500
    );
    if (!searchRes.ok) return { streams: [], subtitles: [] };
    const searchHtml = await searchRes.text();

    const cardRe =
      /<a\s+href="(https:\/\/kivaro\.to\/Drama\/[^"]+)"[^>]*class="card__title"[^>]*title="([^"]+)"/gi;
    let bestUrl: string | null = null;
    let bestTitle: string | null = null;
    let bestScore = 0;
    let match: RegExpExecArray | null;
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
      4500
    );
    if (!dramaRes.ok) return { streams: [], subtitles: [] };
    const dramaHtml = await dramaRes.text();

    const epNum = Math.max(1, Math.floor(params.episode || 1));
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
      4000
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
        4000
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
            3000
          ).catch(() => null)
        : Promise.resolve(null),
    ]);

    if (!srcRes.ok) return { streams: [], subtitles: [] };
    const srcJson = (await srcRes.json().catch(() => null)) as {
      ok?: boolean;
      src?: string;
      list?: unknown[];
    } | null;
    if (!srcJson || !srcJson.ok) return { streams: [], subtitles: [] };

    const rawList = Array.isArray(srcJson.list)
      ? srcJson.list
      : typeof srcJson.src === 'string'
        ? [srcJson.src]
        : [];

    const streams: RankedStream[] = [];
    const seen = new Set<string>();
    rawList.forEach((rawUrl, idx) => {
      if (typeof rawUrl !== 'string' || !/^https?:\/\//i.test(rawUrl)) return;
      if (seen.has(rawUrl)) return;
      seen.add(rawUrl);
      streams.push({
        url: rawUrl,
        format: /\.mp4(\?|$)/i.test(rawUrl) ? 'mp4' : 'hls',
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
          matchedId: bestUrl!,
          upstreamTitle: bestTitle || undefined,
          similarityPct: bestScore,
          upstreamEpisode: epNum,
        },
        _rank: 97 - idx,
      });
    });

    const subtitles: ImaxSubtitleTrack[] = [];
    if (subRes && subRes.ok) {
      const subJson = (await subRes.json().catch(() => null)) as
        | { lang?: string; url?: string; urls?: string[] }[]
        | null;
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

function slugifyDramaTitle(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

async function resolveDramaHQStreams(params: {
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  title?: string;
  season?: number;
  episode?: number;
}): Promise<{ streams: RankedStream[]; subtitles: ImaxSubtitleTrack[] }> {
  const slug = slugifyDramaTitle(params.title || '');
  if (!slug) return { streams: [], subtitles: [] };

  const season = Math.max(1, Math.floor(params.season || 1));
  const episode = Math.max(1, Math.floor(params.episode || 1));

  try {
    const pageUrl =
      params.mediaType === 'tv'
        ? `${DRAMAHQ_BASE}/watch/drama/${slug}/season-${season}/episode-${episode}`
        : `${DRAMAHQ_BASE}/watch/movie/${slug}`;
    const res = await fetchWithTimeout(
      pageUrl,
      { headers: { Accept: 'text/html', 'User-Agent': USER_AGENT } },
      4500
    );
    if (!res.ok) return { streams: [], subtitles: [] };
    const html = await res.text();

    const match = html.match(/<script id="dhq-initial-data"[^>]*>([\s\S]*?)<\/script>/);
    if (!match) return { streams: [], subtitles: [] };
    const data = JSON.parse(match[1]) as {
      tmdbId?: string | number;
      detail?: { title?: string };
      warmPayload?: {
        tmdbId?: string | number;
        title?: string;
        audioLanguageGroups?: {
          label?: string;
          servers?: {
            directCdnUrl?: string;
            format?: string;
            providerId?: string;
            server?: string;
            qualities?: { quality?: string }[];
          }[];
        }[];
        subtitleTracks?: {
          url?: string;
          src?: string;
          label?: string;
          language?: string;
          default?: boolean;
        }[];
      };
    };

    const pageTmdbId = Number.parseInt(
      String(data?.tmdbId || data?.warmPayload?.tmdbId || '0'),
      10
    );
    if (pageTmdbId > 0 && params.tmdbId > 0 && pageTmdbId !== params.tmdbId) {
      return { streams: [], subtitles: [] };
    }

    const wp = data?.warmPayload;
    if (!wp || !Array.isArray(wp.audioLanguageGroups)) {
      return { streams: [], subtitles: [] };
    }

    const candidateMirrors: RankedStream[] = [];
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
            matchedId: String(pageTmdbId || params.tmdbId),
            upstreamTitle: wp?.title || data?.detail?.title || undefined,
            upstreamEpisode: params.mediaType === 'tv' ? episode : null,
          },
          _rank: srv?.providerId === 'kisskh' ? 96 : 90,
        });
      }
    }

    const checked = await Promise.all(
      candidateMirrors.map(async (m) => {
        const probe = await probeMirrorHealth(m);
        return probe.ok ? m : null;
      })
    );
    const streams = checked.filter((m): m is RankedStream => m !== null);

    const subtitles: ImaxSubtitleTrack[] = [];
    const seenSub = new Set<string>();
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

async function probeMirrorHealth(
  stream: RankedStream
): Promise<{ ok: boolean; latencyMs: number }> {
  const start = Date.now();
  try {
    const headers: Record<string, string> = { ...(stream.headers || {}) };
    if (stream.format === 'mp4') headers.Range = 'bytes=0-1024';
    const r = await fetchWithTimeout(stream.url, { headers }, 2200);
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

async function probeAndRankMirrors(
  candidates: RankedStream[]
): Promise<ImaxDirectStream[]> {
  const deduped: RankedStream[] = [];
  const seen = new Set<string>();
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
    .filter(
      (c) =>
        c.probe.ok ||
        c.stream.provider === 'AnimeSalt' ||
        c.stream.provider === 'ToonStream' ||
        c.stream.provider === 'HindiLinks4U'
    )
    .sort((a, b) => {
      const rankDiff = (b.stream._rank || 0) - (a.stream._rank || 0);
      if (rankDiff !== 0) return rankDiff;
      return a.probe.latencyMs - b.probe.latencyMs;
    })
    .map(({ stream: { _rank, ...clean } }) => clean);

  if (healthy.length > 0) return healthy;

  return deduped
    .sort((a, b) => (b._rank || 0) - (a._rank || 0))
    .map(({ _rank, ...clean }) => clean);
}

/**
 * Parallel multi-provider HTTP fan-out (VidLink + VidRock + OpenSubtitles)
 * with live mirror health verification and automatic fallback ordering.
 */
export async function resolveMediaStreamsFallback(params: {
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  imdbId?: string | null;
  season?: number;
  episode?: number;
  title?: string;
  isKDrama?: boolean;
}): Promise<ImaxStreamBundle> {
  if (!params.tmdbId || params.tmdbId <= 0) {
    return { streams: [], subtitles: [] };
  }

  const resolveImdb = async (): Promise<string | null> => {
    if (params.imdbId) return params.imdbId;
    const imdbMeta = await getImdbRating(params.tmdbId, params.mediaType).catch(
      () => null
    );
    return imdbMeta?.imdbId ?? null;
  };

  const [
    vidLinkRes,
    vidRockRes,
    kivaroRes,
    dramaHqRes,
    animeSaltRes,
    toonStreamRes,
    hindiLinksRes,
    imdbResolved,
  ] = await Promise.allSettled([
    resolveVidLinkStreams(params),
    resolveVidRockStreams(params),
    params.title
      ? resolveKivaroStreams({ title: params.title, episode: params.episode })
      : Promise.resolve({ streams: [], subtitles: [] }),
    params.title
      ? resolveDramaHQStreams(params)
      : Promise.resolve({ streams: [], subtitles: [] }),
    params.title
      ? resolveAnimeSaltStreams(params)
      : Promise.resolve({ streams: [], subtitles: [] }),
    params.title
      ? resolveToonStreamStreams(params)
      : Promise.resolve({ streams: [], subtitles: [] }),
    params.title && params.mediaType === 'movie'
      ? resolveHindiLinks4uStreams(params)
      : Promise.resolve({ streams: [], subtitles: [] }),
    resolveImdb(),
  ]);

  const rawStreams: RankedStream[] = [];
  const subtitles: ImaxSubtitleTrack[] = [];
  const seenSubUrls = new Set<string>();

  for (const settled of [
    kivaroRes,
    dramaHqRes,
    animeSaltRes,
    toonStreamRes,
    vidLinkRes,
    vidRockRes,
    hindiLinksRes,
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

  const [streams, extraSubs] = await Promise.all([
    probeAndRankMirrors(rawStreams),
    imdbResolved.status === 'fulfilled' && imdbResolved.value
      ? fetchOpenSubtitlesStremio({ ...params, imdbId: imdbResolved.value })
      : Promise.resolve([]),
  ]);

  for (const sub of extraSubs) {
    if (!seenSubUrls.has(sub.url)) {
      seenSubUrls.add(sub.url);
      subtitles.push(sub);
    }
  }

  return {
    streams,
    subtitles: normalizeSubtitleTracks(subtitles),
    providerStatuses: [
      ...(params.title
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
            } satisfies ImaxProviderStatus,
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
            } satisfies ImaxProviderStatus,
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
            } satisfies ImaxProviderStatus,
            {
              provider: 'ToonStream',
              status:
                toonStreamRes.status === 'rejected'
                  ? 'error'
                  : streams.some((s) => s.provider === 'ToonStream')
                    ? 'ready'
                    : 'empty',
              mirrorCount: streams.filter((s) => s.provider === 'ToonStream').length,
              healthyCount: streams.filter(
                (s) => s.provider === 'ToonStream' && s.probeOk !== false
              ).length,
            } satisfies ImaxProviderStatus,
            ...(params.mediaType === 'movie'
              ? [
                  {
                    provider: 'HindiLinks4U',
                    status:
                      hindiLinksRes.status === 'rejected'
                        ? 'error'
                        : streams.some((s) => s.provider === 'HindiLinks4U')
                          ? 'ready'
                          : 'empty',
                    mirrorCount: streams.filter((s) => s.provider === 'HindiLinks4U')
                      .length,
                    healthyCount: streams.filter(
                      (s) => s.provider === 'HindiLinks4U' && s.probeOk !== false
                    ).length,
                  } satisfies ImaxProviderStatus,
                ]
              : []),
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
        healthyCount: streams.filter((s) => s.provider === 'VidLink' && s.probeOk !== false)
          .length,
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
        healthyCount: streams.filter((s) => s.provider === 'VidRock' && s.probeOk !== false)
          .length,
      },
    ] satisfies ImaxProviderStatus[],
  };
}

export const resolveVidLinkFallback = resolveMediaStreamsFallback;

/**
 * Resolves direct DASH/HLS streams & subtitles for Movies/TV/K-Drama via Vercel `/api/media/streams`,
 * with automatic fallback to client-side multi-provider parallel resolution.
 */
async function fetchImaxMediaStreamsUncached(params: {
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  imdbId?: string | null;
  season?: number;
  episode?: number;
  title?: string;
  isKDrama?: boolean;
}): Promise<ImaxStreamBundle> {
  const baseUrl = getDevAuthBaseUrl();
  if (baseUrl) {
    try {
      const query = new URLSearchParams({
        mediaType: params.mediaType,
        tmdbId: String(params.tmdbId),
      });
      if (params.imdbId) query.set('imdbId', params.imdbId);
      if (params.title) query.set('title', params.title);
      if (params.isKDrama) query.set('isKDrama', '1');
      if (params.mediaType === 'tv') {
        query.set('season', String(Math.max(1, params.season || 1)));
        query.set('episode', String(Math.max(1, params.episode || 1)));
      }
      const [res, animeSaltRes, toonStreamRes, hindiLinksRes] = await Promise.all([
        fetchWithTimeout(
          `${baseUrl}/api/media/streams?${query.toString()}`,
          { headers: { Accept: 'application/json' } },
          7500
        ).catch(() => null),
        params.title
          ? resolveAnimeSaltStreams(params).catch(() => ({
              streams: [] as ImaxDirectStream[],
              subtitles: [] as ImaxSubtitleTrack[],
            }))
          : Promise.resolve({
              streams: [] as ImaxDirectStream[],
              subtitles: [] as ImaxSubtitleTrack[],
            }),
        params.title
          ? resolveToonStreamStreams(params).catch(() => ({
              streams: [] as ImaxDirectStream[],
              subtitles: [] as ImaxSubtitleTrack[],
            }))
          : Promise.resolve({
              streams: [] as ImaxDirectStream[],
              subtitles: [] as ImaxSubtitleTrack[],
            }),
        params.title && params.mediaType === 'movie'
          ? resolveHindiLinks4uStreams(params).catch(() => ({
              streams: [] as ImaxDirectStream[],
              subtitles: [] as ImaxSubtitleTrack[],
            }))
          : Promise.resolve({
              streams: [] as ImaxDirectStream[],
              subtitles: [] as ImaxSubtitleTrack[],
            }),
      ]);
      const payload = res ? await res.json().catch(() => ({})) : {};
      const serverStreams: ImaxDirectStream[] =
        res?.ok && Array.isArray(payload?.streams)
          ? payload.streams.filter(
              (s: ImaxDirectStream) =>
                s.provider !== 'AnimeSalt' &&
                s.provider !== 'ToonStream' &&
                s.provider !== 'HindiLinks4U'
            )
          : [];
      const mergedStreams = [
        ...animeSaltRes.streams,
        ...toonStreamRes.streams,
        ...serverStreams,
        ...hindiLinksRes.streams,
      ];
      if (mergedStreams.length > 0) {
        const defaultVerification = {
          matchedBy: 'tmdb_id' as const,
          idType: 'tmdb' as const,
          matchedId: String(params.tmdbId),
          upstreamEpisode:
            params.mediaType === 'tv' ? Math.max(1, params.episode || 1) : null,
        };
        const serverStatuses = Array.isArray(payload.providerStatuses)
          ? (payload.providerStatuses as ImaxProviderStatus[]).filter(
              (st) =>
                st.provider !== 'AnimeSalt' &&
                st.provider !== 'ToonStream' &&
                st.provider !== 'HindiLinks4U'
            )
          : [];
        return {
          streams: mergedStreams.map((s: ImaxDirectStream) => ({
            ...s,
            verification: s.verification ?? defaultVerification,
          })),
          subtitles: Array.isArray(payload.subtitles)
            ? normalizeSubtitleTracks(payload.subtitles)
            : [],
          providerStatuses: [
            ...serverStatuses,
            ...(params.title
              ? [
                  {
                    provider: 'AnimeSalt',
                    status: animeSaltRes.streams.length > 0 ? 'ready' : 'empty',
                    mirrorCount: animeSaltRes.streams.length,
                    healthyCount: animeSaltRes.streams.length,
                  } satisfies ImaxProviderStatus,
                  {
                    provider: 'ToonStream',
                    status: toonStreamRes.streams.length > 0 ? 'ready' : 'empty',
                    mirrorCount: toonStreamRes.streams.length,
                    healthyCount: toonStreamRes.streams.length,
                  } satisfies ImaxProviderStatus,
                  ...(params.mediaType === 'movie'
                    ? [
                        {
                          provider: 'HindiLinks4U',
                          status:
                            hindiLinksRes.streams.length > 0 ? 'ready' : 'empty',
                          mirrorCount: hindiLinksRes.streams.length,
                          healthyCount: hindiLinksRes.streams.length,
                        } satisfies ImaxProviderStatus,
                      ]
                    : []),
                ]
              : []),
          ],
        };
      }
    } catch {
      // Fall back to direct resolver below
    }
  }

  return resolveMediaStreamsFallback(params);
}

export async function fetchImaxMediaStreams(params: {
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  imdbId?: string | null;
  season?: number;
  episode?: number;
  title?: string;
  isKDrama?: boolean;
}): Promise<ImaxStreamBundle> {
  const key = getMediaPrefetchKey(params);
  const prefetched = consumePrefetch<ImaxStreamBundle>(key);
  if (prefetched) return prefetched;
  return fetchImaxMediaStreamsUncached(params);
}

export function prefetchImaxMediaStreams(params: {
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  imdbId?: string | null;
  season?: number;
  episode?: number;
  title?: string;
  isKDrama?: boolean;
}): string {
  const key = getMediaPrefetchKey(params);
  if (!hasPrefetch(key)) {
    void registerPrefetch(
      key,
      fetchImaxMediaStreamsUncached(params).catch(() => ({
        streams: [],
        subtitles: [],
      }))
    );
  }
  return key;
}
