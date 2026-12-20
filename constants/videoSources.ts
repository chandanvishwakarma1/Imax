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

/**
 * Single source of truth for playback servers, smart downloader probing,
 * and server benchmark logs. Adding a server here automatically adds it everywhere.
 */
export const VIDEO_SOURCES: VideoSourceConfig[] = [
  { id: 'embed', name: 'Server 12', domain: 'https://1embed.lol' },
  { id: 'playapi', name: 'Server 13', domain: 'https://playapi.cyou/embed' },
  { id: 'vidzen', name: 'Server 7', domain: 'https://vidzen.fun' },
  { id: 'videasy', name: 'Server 8', domain: 'https://videasy.xyz' },
  { id: 'vaplyer', name: 'Server 9', domain: 'https://peachify.net/embed' },
  { id: 'cinesrc', name: 'Server 10', domain: 'https://cinesrc.st/embed/' },
  { id: 'vidy', name: 'Server 11', domain: 'https://vidy.st' },
  { id: 'zxc', name: 'Server 1', domain: 'https://zxcstream.com/watch' },
  { id: 'cinemaos', name: 'Server 2', domain: 'https://cinemaos.tech/player' },
  { id: 'vidlux', name: 'Server 3', domain: 'https://vidlux.xyz/embed' },
  { id: 'vidsrcfyi', name: 'Server 4', domain: 'https://vidsrc.fyi/embed' },
  { id: 'vidluxsite', name: 'Server 5', domain: 'https://vidlux.site/embed' },
  { id: 'vidsrcsbs', name: 'Server 6', domain: 'https://vidsrc.sh/embed' },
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
