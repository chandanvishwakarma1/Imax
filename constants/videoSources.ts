export interface VideoSourceConfig {
  id: string;
  name: string;
  domain: string;
  /** Optional custom URL builder for servers whose embed path differs from standard `/movie/{id}` or `/tv/{id}/{s}/{e}`. */
  buildUrl?: (
    mediaType: 'movie' | 'tv',
    contentId: number,
    season?: number,
    episode?: number
  ) => string;
}

export type AnimeAudioTrack = 'sub' | 'dub';

export interface AnimeIds {
  anilistId?: number;
  malId?: number;
  title?: string;
  isAdult?: boolean;
  includeAdultSources?: boolean;
}

export interface AnimeVideoSourceConfig {
  id: string;
  name: string;
  buildUrl: (
    ids: AnimeIds,
    episode: number,
    track: AnimeAudioTrack
  ) => string | null;
}

export interface ResolvedAnimeSource {
  id: string;
  name: string;
  url: string;
  isAnimeNative: boolean;
  isDirectStream?: boolean;
}

/**
 * Single source of truth for playback servers, smart downloader probing,
 * and server benchmark logs. Adding a server here automatically adds it everywhere.
 */
export const VIDEO_SOURCES: VideoSourceConfig[] = [
  { id: 'vidrift', name: 'Server 17', domain: 'https://embed.vidrift.net/embed' },
  // { id: 'frembed', name: 'Server 19', domain: 'https://frembed.blog/embed' }, // ad blocker [RED ALERT]
  { id: 'zxc', name: 'Server 1', domain: 'https://zxcstream.com/watch' },
  { id: 'embed', name: 'Server 12', domain: 'https://1embed.lol' },
  { id: 'playapi', name: 'Server 13', domain: 'https://playapi.cyou/embed' },
  { id: 'vidzen', name: 'Server 7', domain: 'https://vidzen.fun' },
  { id: 'vaplyer', name: 'Server 9', domain: 'https://peachify.net/embed' },
  { id: 'vidy', name: 'Server 11', domain: 'https://vidy.st' },
  { id: 'vidnest', name: 'Server 18', domain: 'https://vidnest.fun' },
  { id: 'vidsrcsbs', name: 'Server 6', domain: 'https://vidsrc.sh/embed' },
  { id: 'vidsrc2.ru', name: 'Server 15', domain: 'https://vidsrc2.ru/embed' },
  { id: 'vidsrc.ir', name: 'Server 16', domain: 'https://vidsrc.ir/embed' },
  // { id: 'autoembed', name: 'Server 14', domain: 'https://autoembed.sbs/embed' }, // ad blocker [RED ALERT]
  { id: 'videasy', name: 'Server 8', domain: 'https://videasy.xyz' },
  { id: 'vidlux', name: 'Server 3', domain: 'https://vidlux.xyz/embed' },
  // { id: 'vidsrcfyi', name: 'Server 4', domain: 'https://vidsrc.fyi/embed' }, // ad blocker [RED ALERT]
  { id: 'vidluxsite', name: 'Server 5', domain: 'https://vidlux.site/embed' },
];

export function slugifyAnimeTitle(rawTitle: string): string {
  return rawTitle
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Dedicated Anime sources: direct-stream `imax` resolver first, alongside
 * 18+-gated `AnimeIDHentai` and `ZokoAnime` (placed before `VIDEO_SOURCES`).
 */
export const ANIME_VIDEO_SOURCES: AnimeVideoSourceConfig[] = [
  {
    id: 'imax-direct',
    name: 'imax',
    buildUrl: () => 'imax://direct',
  },
  {
    id: 'animeidhentai',
    name: 'AnimeIDHentai',
    buildUrl: ({ title, includeAdultSources }, episode) => {
      if (!includeAdultSources || !title) return null;
      const slug = slugifyAnimeTitle(title);
      return slug ? `https://animeidhentai.com/${slug}-episode-${episode}/` : null;
    },
  },
  {
    id: 'zokoanime-mal',
    name: 'ZokoAnime',
    buildUrl: ({ malId }, episode, track) =>
      malId
        ? `https://zokoanime.video/stream/mal/${malId}/${episode}/${track}?color=E50914&autoplay=1`
        : null,
  },
];

/**
 * Dedicated K-Drama / Korean film embed servers placed right after `imax`
 * direct streams and before generic `VIDEO_SOURCES`.
 */
export const KDRAMA_VIDEO_SOURCES: VideoSourceConfig[] = [
  {
    id: 'vidlink-kdrama',
    name: 'VidLink',
    domain: 'https://vidlink.pro',
    buildUrl: (mediaType, contentId, season = 1, episode = 1) =>
      mediaType === 'tv'
        ? `https://vidlink.pro/tv/${contentId}/${season}/${episode}?primaryColor=E50914&autoplay=true`
        : `https://vidlink.pro/movie/${contentId}?primaryColor=E50914&autoplay=true`,
  },
];

export function buildPlayerUrl(
  domain: string,
  mediaType: 'movie' | 'tv',
  contentId: number,
  season = 1,
  episode = 1
): string {
  const base = domain.replace(/\/+$/, '');
  const isCinemaOS = base.toLowerCase().includes('cinemaos');
  if (mediaType === 'tv') {
    return isCinemaOS
      ? `${base}/${contentId}/${season}/${episode}?nextEpisode=true&autoplayNextEpisode=true&episodeSelector=true&overlay=true&color=E50914&autoplay=true`
      : `${base}/tv/${contentId}/${season}/${episode}?nextEpisode=true&autoplayNextEpisode=true&episodeSelector=true&overlay=true&color=E50914&autoplay=true`;
  }
  return isCinemaOS
    ? `${base}/${contentId}?overlay=true&color=E50914&autoplay=true`
    : `${base}/movie/${contentId}?overlay=true&color=E50914&autoplay=true`;
}

/**
 * Resolves the player/prober URL for a configured `VideoSourceConfig` entry.
 */
export function resolvePlayerUrl(
  source: VideoSourceConfig,
  mediaType: 'movie' | 'tv',
  contentId: number,
  season = 1,
  episode = 1
): string {
  if (typeof source.buildUrl === 'function') {
    return source.buildUrl(mediaType, contentId, season, episode);
  }
  return buildPlayerUrl(source.domain, mediaType, contentId, season, episode);
}

/**
 * Returns all Anime servers first, followed by every server from `VIDEO_SOURCES`
 * as fallback sources from the single source of truth.
 */
export function getAnimePlayerSources(options: {
  anilistId?: number;
  malId?: number;
  title?: string;
  isAdult?: boolean;
  includeAdultSources?: boolean;
  tmdbId?: number;
  tmdbMediaType?: 'movie' | 'tv';
  fallbackContentId: number;
  mediaType: 'movie' | 'tv';
  season?: number;
  episode?: number;
  track?: AnimeAudioTrack;
}): ResolvedAnimeSource[] {
  const {
    anilistId,
    malId,
    title,
    isAdult,
    includeAdultSources = false,
    tmdbId,
    tmdbMediaType,
    fallbackContentId,
    mediaType,
    season = 1,
    episode = 1,
    track = 'sub',
  } = options;

  const safeEpisode = Math.max(1, Math.floor(episode || 1));
  const resolved: ResolvedAnimeSource[] = [];

  for (const source of ANIME_VIDEO_SOURCES) {
    const url = source.buildUrl(
      { anilistId, malId, title, isAdult, includeAdultSources },
      safeEpisode,
      track
    );
    if (url) {
      resolved.push({
        id: source.id,
        name: source.name,
        url,
        isAnimeNative: true,
        isDirectStream: source.id === 'imax-direct',
      });
    }
  }

  if (tmdbId && tmdbId > 0) {
    const fallbackType = tmdbMediaType ?? mediaType;

    for (const source of VIDEO_SOURCES) {
      resolved.push({
        id: source.id,
        name: source.name,
        url: resolvePlayerUrl(source, fallbackType, tmdbId, season, safeEpisode),
        isAnimeNative: false,
      });
    }
  } else if (!anilistId && !malId && fallbackContentId > 0) {
    const fallbackType = tmdbMediaType ?? mediaType;
    for (const source of VIDEO_SOURCES) {
      resolved.push({
        id: source.id,
        name: source.name,
        url: resolvePlayerUrl(source, fallbackType, fallbackContentId, season, safeEpisode),
        isAnimeNative: false,
      });
    }
  }

  return resolved;
}

/**
 * Returns the direct `imax` native stream source first for Movies/TV/K-Drama,
 * followed by dedicated K-Drama servers (when `isKDrama` is true) and every
 * fallback embed server from `VIDEO_SOURCES`.
 */
export function getMediaPlayerSources(
  mediaType: 'movie' | 'tv',
  contentId: number,
  season = 1,
  episode = 1,
  options?: { isKDrama?: boolean }
): ResolvedAnimeSource[] {
  const safeEpisode = Math.max(1, Math.floor(episode || 1));
  const resolved: ResolvedAnimeSource[] = [
    {
      id: 'imax-direct',
      name: 'imax',
      url: 'imax://direct',
      isAnimeNative: false,
      isDirectStream: true,
    },
  ];

  const orderedFallbacks = options?.isKDrama
    ? [...KDRAMA_VIDEO_SOURCES, ...VIDEO_SOURCES]
    : VIDEO_SOURCES;

  for (const source of orderedFallbacks) {
    resolved.push({
      id: source.id,
      name: source.name,
      url: resolvePlayerUrl(source, mediaType, contentId, season, safeEpisode),
      isAnimeNative: false,
    });
  }

  return resolved;
}
