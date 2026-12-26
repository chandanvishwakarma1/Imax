import { getImdbRating } from '@/api/getProviders';

export interface OpenSubtitleResult {
  id: string;
  url: string;
  language: string;
  langCode: string;
  fileName: string;
  releaseName?: string;
  encoding?: string;
  fps?: number;
  downloads?: number;
  source: 'OpenSubtitles';
}

export interface OpenSubtitlesSearchParams {
  title?: string;
  query?: string;
  mediaType: 'movie' | 'tv';
  tmdbId?: number;
  imdbId?: string | null;
  anilistId?: number;
  malId?: number;
  season?: number;
  episode?: number;
}

const OPENSUBTITLES_STREMIO = 'https://opensubtitles-v3.strem.io';
const SUBS_DOWNLOAD_BASE =
  'https://subs5.strem.io/en/download/subencoding-stremio-utf8/src-api/file';
const REST_OPENSUBTITLES = 'https://rest.opensubtitles.org/search';
const CINEMETA_BASE = 'https://v3-cinemeta.strem.io';

const LANG_NAME_MAP: Record<string, string> = {
  eng: 'English',
  en: 'English',
  spa: 'Spanish',
  es: 'Spanish',
  spl: 'Spanish (LA)',
  fre: 'French',
  fra: 'French',
  fr: 'French',
  ger: 'German',
  deu: 'German',
  de: 'German',
  ita: 'Italian',
  it: 'Italian',
  por: 'Portuguese',
  pt: 'Portuguese',
  pob: 'Portuguese (BR)',
  'pt-br': 'Portuguese (BR)',
  jpn: 'Japanese',
  ja: 'Japanese',
  kor: 'Korean',
  ko: 'Korean',
  zho: 'Chinese',
  chi: 'Chinese',
  zh: 'Chinese',
  ara: 'Arabic',
  ar: 'Arabic',
  hin: 'Hindi',
  hi: 'Hindi',
  ben: 'Bengali',
  bn: 'Bengali',
  tam: 'Tamil',
  ta: 'Tamil',
  tel: 'Telugu',
  te: 'Telugu',
  mal: 'Malayalam',
  ml: 'Malayalam',
  mar: 'Marathi',
  mr: 'Marathi',
  urd: 'Urdu',
  ur: 'Urdu',
  tur: 'Turkish',
  tr: 'Turkish',
  rus: 'Russian',
  ru: 'Russian',
  dut: 'Dutch',
  nld: 'Dutch',
  nl: 'Dutch',
  pol: 'Polish',
  pl: 'Polish',
  ron: 'Romanian',
  rum: 'Romanian',
  ro: 'Romanian',
  ind: 'Indonesian',
  id: 'Indonesian',
  may: 'Malay',
  msa: 'Malay',
  ms: 'Malay',
  tha: 'Thai',
  th: 'Thai',
  vie: 'Vietnamese',
  vi: 'Vietnamese',
  ell: 'Greek',
  gre: 'Greek',
  el: 'Greek',
  heb: 'Hebrew',
  he: 'Hebrew',
  swe: 'Swedish',
  sv: 'Swedish',
  nor: 'Norwegian',
  no: 'Norwegian',
  dan: 'Danish',
  da: 'Danish',
  fin: 'Finnish',
  fi: 'Finnish',
  ces: 'Czech',
  cze: 'Czech',
  cs: 'Czech',
  hun: 'Hungarian',
  hu: 'Hungarian',
  ukr: 'Ukrainian',
  uk: 'Ukrainian',
  per: 'Persian',
  fas: 'Persian',
  fa: 'Persian',
  hrv: 'Croatian',
  hr: 'Croatian',
  srp: 'Serbian',
  sr: 'Serbian',
  bul: 'Bulgarian',
  bg: 'Bulgarian',
  slv: 'Slovenian',
  sl: 'Slovenian',
  slk: 'Slovak',
  slo: 'Slovak',
  sk: 'Slovak',
  tgl: 'Tagalog',
  tl: 'Tagalog',
};

export function normalizeSubtitleLanguage(raw?: string | null): string {
  const clean = (raw || '').trim();
  if (!clean) return 'Unknown';
  const lower = clean.toLowerCase();
  if (LANG_NAME_MAP[lower]) return LANG_NAME_MAP[lower];
  if (lower.includes('-')) {
    const base = lower.split('-')[0];
    if (LANG_NAME_MAP[base]) return LANG_NAME_MAP[base];
  }
  return clean.length <= 3 ? clean.toUpperCase() : clean;
}

async function fetchJsonWithTimeout(
  url: string,
  headers?: Record<string, string>,
  timeoutMs = 7000
): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface ResolvedImdbTarget {
  imdbId: string | null;
  mediaType: 'movie' | 'tv';
  season: number;
}

const ANIME_IMDB_CACHE = new Map<string, ResolvedImdbTarget>();

async function resolveAnimeImdbTarget(params: {
  anilistId?: number;
  malId?: number;
  fallbackMediaType: 'movie' | 'tv';
  fallbackSeason: number;
}): Promise<ResolvedImdbTarget | null> {
  const source = params.malId ? 'myanimelist' : params.anilistId ? 'anilist' : null;
  const id = params.malId || params.anilistId;
  if (!source || !id) return null;

  const cacheKey = `${source}:${id}`;
  const cached = ANIME_IMDB_CACHE.get(cacheKey);
  if (cached) return cached;

  const endpoints = [
    `https://arm.haglund.dev/api/v2/ids?source=${source}&id=${id}`,
    `https://relations.yuna.moe/api/v2/ids?source=${source}&id=${id}`,
  ];

  for (const url of endpoints) {
    const data = await fetchJsonWithTimeout(url, { Accept: 'application/json' }, 4500);
    if (data && typeof data === 'object' && typeof data.imdb === 'string' && data.imdb.startsWith('tt')) {
      const resolved: ResolvedImdbTarget = {
        imdbId: data.imdb,
        mediaType: String(data.media || '').toUpperCase() === 'MOVIE' ? 'movie' : params.fallbackMediaType,
        season:
          typeof data['themoviedb-season'] === 'number' && data['themoviedb-season'] > 0
            ? data['themoviedb-season']
            : params.fallbackSeason,
      };
      ANIME_IMDB_CACHE.set(cacheKey, resolved);
      return resolved;
    }
  }

  return null;
}

async function resolveImdbViaCinemeta(
  query: string,
  mediaType: 'movie' | 'tv'
): Promise<string | null> {
  const clean = query.trim();
  if (!clean) return null;
  const types: ('movie' | 'series')[] =
    mediaType === 'movie' ? ['movie', 'series'] : ['series', 'movie'];

  for (const t of types) {
    const data = await fetchJsonWithTimeout(
      `${CINEMETA_BASE}/catalog/${t}/top/search=${encodeURIComponent(clean)}.json`,
      { Accept: 'application/json' },
      5000
    );
    const first = Array.isArray(data?.metas) ? data.metas[0] : null;
    if (typeof first?.id === 'string' && first.id.startsWith('tt')) {
      return first.id;
    }
  }
  return null;
}

async function fetchStremioOpenSubtitles(
  imdbId: string,
  mediaType: 'movie' | 'tv',
  season: number,
  episode: number
): Promise<OpenSubtitleResult[]> {
  const resource =
    mediaType === 'tv'
      ? `series/${encodeURIComponent(imdbId)}:${Math.max(1, season)}:${Math.max(1, episode)}`
      : `movie/${encodeURIComponent(imdbId)}`;

  const data = await fetchJsonWithTimeout(
    `${OPENSUBTITLES_STREMIO}/subtitles/${resource}.json`,
    { Accept: 'application/json' },
    8000
  );
  const rows: any[] = Array.isArray(data?.subtitles) ? data.subtitles : [];
  const results: OpenSubtitleResult[] = [];
  const seenUrls = new Set<string>();

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const url = typeof row?.url === 'string' ? row.url.trim() : '';
    if (!url || seenUrls.has(url)) continue;
    seenUrls.add(url);

    const langCode = String(row?.lang || 'und').toLowerCase();
    const language = normalizeSubtitleLanguage(langCode);
    const fileName =
      String(row?.subtitleFileName || row?.movieReleaseName || '').trim() ||
      `${language} Subtitle #${i + 1}`;
    const releaseName =
      typeof row?.movieReleaseName === 'string' && row.movieReleaseName.trim()
        ? row.movieReleaseName.trim()
        : undefined;
    const fps =
      typeof row?.fpsMilli === 'number' && row.fpsMilli > 0
        ? Number((row.fpsMilli / 1000).toFixed(3))
        : undefined;

    results.push({
      id: `${String(row?.id || i)}-${langCode}`,
      url,
      language,
      langCode,
      fileName,
      releaseName,
      encoding: typeof row?.SubEncoding === 'string' ? row.SubEncoding : undefined,
      fps,
      source: 'OpenSubtitles',
    });
  }

  return results;
}

async function fetchRestOpenSubtitlesByQuery(
  pathSegment: string,
  targetSeason?: number,
  targetEpisode?: number
): Promise<OpenSubtitleResult[]> {
  const data = await fetchJsonWithTimeout(
    `${REST_OPENSUBTITLES}/${pathSegment}`,
    {
      Accept: 'application/json',
      'User-Agent': 'TemporaryUserAgent',
    },
    8000
  );
  if (!Array.isArray(data)) return [];

  const results: OpenSubtitleResult[] = [];
  const seenUrls = new Set<string>();

  for (let i = 0; i < data.length; i++) {
    const row = data[i];
    const fileId = String(row?.IDSubtitleFile || '').trim();
    if (!fileId) continue;

    const url = `${SUBS_DOWNLOAD_BASE}/${encodeURIComponent(fileId)}`;
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);

    const langCode = String(row?.ISO639 || 'und').toLowerCase();
    const language = normalizeSubtitleLanguage(row?.LanguageName || langCode);
    const fileName =
      String(row?.SubFileName || row?.MovieReleaseName || '').trim() ||
      `${language} Subtitle (${fileId})`;
    const downloads = Number.parseInt(String(row?.SubDownloadsCnt || '0'), 10);
    const fpsVal = Number.parseFloat(String(row?.MovieFPS || '0'));

    const rowSeason = Number.parseInt(String(row?.SeriesSeason || '0'), 10);
    const rowEp = Number.parseInt(String(row?.SeriesEpisode || '0'), 10);
    const matchesEpisode =
      targetSeason && targetEpisode && rowSeason === targetSeason && rowEp === targetEpisode;

    results.push({
      id: `rest-${fileId}`,
      url,
      language,
      langCode,
      fileName: matchesEpisode
        ? fileName
        : rowSeason > 0 && rowEp > 0
          ? `[S${rowSeason}E${rowEp}] ${fileName}`
          : fileName,
      releaseName:
        typeof row?.MovieReleaseName === 'string' && row.MovieReleaseName.trim()
          ? row.MovieReleaseName.trim()
          : undefined,
      encoding: typeof row?.SubEncoding === 'string' ? row.SubEncoding : undefined,
      fps: Number.isFinite(fpsVal) && fpsVal > 0 ? fpsVal : undefined,
      downloads: Number.isFinite(downloads) && downloads > 0 ? downloads : undefined,
      source: 'OpenSubtitles',
    });
  }

  return results;
}

function sortOpenSubtitles(
  list: OpenSubtitleResult[],
  preferredSeason?: number,
  preferredEpisode?: number
): OpenSubtitleResult[] {
  return [...list].sort((a, b) => {
    const aEn = a.language === 'English' ? 0 : 1;
    const bEn = b.language === 'English' ? 0 : 1;
    if (aEn !== bEn) return aEn - bEn;

    if (preferredSeason && preferredEpisode) {
      const epTag = `S${String(preferredSeason).padStart(2, '0')}E${String(preferredEpisode).padStart(2, '0')}`;
      const aMatch = a.fileName.toUpperCase().includes(epTag) ? 0 : 1;
      const bMatch = b.fileName.toUpperCase().includes(epTag) ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
    }

    const langCmp = a.language.localeCompare(b.language);
    if (langCmp !== 0) return langCmp;

    return (b.downloads || 0) - (a.downloads || 0);
  });
}

const OPENSUBS_CACHE = new Map<string, OpenSubtitleResult[]>();

/**
 * Fetches ALL available OpenSubtitles tracks for a movie/episode or custom search query.
 */
export async function searchOpenSubtitles(
  params: OpenSubtitlesSearchParams
): Promise<OpenSubtitleResult[]> {
  const customQuery = (params.query || '').trim();
  const baseSeason = Math.max(1, params.season || 1);
  const episode = Math.max(1, params.episode || 1);

  const cacheKey = `${params.mediaType}:${params.imdbId || ''}:${params.tmdbId || 0}:${params.malId || 0}:${params.anilistId || 0}:${baseSeason}:${episode}:${customQuery.toLowerCase()}`;
  const cached = OPENSUBS_CACHE.get(cacheKey);
  if (cached) return cached;

  let merged: OpenSubtitleResult[] = [];
  const seenUrls = new Set<string>();
  const appendUnique = (items: OpenSubtitleResult[]) => {
    for (const item of items) {
      if (!seenUrls.has(item.url)) {
        seenUrls.add(item.url);
        merged.push(item);
      }
    }
  };

  if (customQuery) {
    const [restRows, cinemetaImdb] = await Promise.all([
      fetchRestOpenSubtitlesByQuery(
        `query-${encodeURIComponent(customQuery)}`,
        params.mediaType === 'tv' ? baseSeason : undefined,
        params.mediaType === 'tv' ? episode : undefined
      ),
      resolveImdbViaCinemeta(customQuery, params.mediaType),
    ]);

    if (cinemetaImdb) {
      const stremioRows = await fetchStremioOpenSubtitles(
        cinemetaImdb,
        params.mediaType,
        baseSeason,
        episode
      );
      appendUnique(stremioRows);
    }
    appendUnique(restRows);

    const sorted = sortOpenSubtitles(merged);
    if (sorted.length > 0) OPENSUBS_CACHE.set(cacheKey, sorted);
    return sorted;
  }

  let targetImdb = (params.imdbId || '').trim() || null;
  let targetMediaType = params.mediaType;
  let targetSeason = baseSeason;

  if (!targetImdb && (params.malId || params.anilistId)) {
    const animeTarget = await resolveAnimeImdbTarget({
      malId: params.malId,
      anilistId: params.anilistId,
      fallbackMediaType: params.mediaType,
      fallbackSeason: baseSeason,
    });
    if (animeTarget?.imdbId) {
      targetImdb = animeTarget.imdbId;
      targetMediaType = animeTarget.mediaType;
      targetSeason = animeTarget.season;
    }
  }

  if (!targetImdb && params.tmdbId && params.tmdbId > 0) {
    const imdbMeta = await getImdbRating(params.tmdbId, params.mediaType).catch(() => null);
    targetImdb = imdbMeta?.imdbId || null;
  }

  if (!targetImdb && params.title) {
    targetImdb = await resolveImdbViaCinemeta(params.title, params.mediaType);
  }

  if (targetImdb) {
    const stremioRows = await fetchStremioOpenSubtitles(
      targetImdb,
      targetMediaType,
      targetSeason,
      episode
    );
    appendUnique(stremioRows);

    if (merged.length === 0) {
      const numericImdb = targetImdb.replace(/^tt/i, '');
      const restPath =
        targetMediaType === 'tv'
          ? `episode-${episode}/imdbid-${numericImdb}/season-${targetSeason}`
          : `imdbid-${numericImdb}`;
      const restByImdb = await fetchRestOpenSubtitlesByQuery(
        restPath,
        targetMediaType === 'tv' ? targetSeason : undefined,
        targetMediaType === 'tv' ? episode : undefined
      );
      appendUnique(restByImdb);
    }
  }

  if (merged.length === 0 && params.title) {
    const fallbackRest = await fetchRestOpenSubtitlesByQuery(
      `query-${encodeURIComponent(params.title.trim())}`,
      targetMediaType === 'tv' ? targetSeason : undefined,
      targetMediaType === 'tv' ? episode : undefined
    );
    appendUnique(fallbackRest);
  }

  merged = sortOpenSubtitles(
    merged,
    targetMediaType === 'tv' ? targetSeason : undefined,
    targetMediaType === 'tv' ? episode : undefined
  );
  if (merged.length > 0) {
    OPENSUBS_CACHE.set(cacheKey, merged);
  }
  return merged;
}
