export interface GenreConfig {
  id: number;
  name: string;
  isSports?: boolean;
}

export const GENRES: GenreConfig[] = [
  { id: 28, name: 'Action' },
  { id: 12, name: 'Adventure' },
  { id: 35, name: 'Comedy' },
  { id: 16, name: 'Animation' },
  { id: 80, name: 'Crime' },
  { id: 99, name: 'Documentary' },
  { id: 18, name: 'Drama' },
  { id: 10751, name: 'Family' },
  { id: 14, name: 'Fantasy' },
  { id: 36, name: 'History' },
  { id: 27, name: 'Horror' },
  { id: 10762, name: 'Kids' },
  { id: 10402, name: 'Music' },
  { id: 9648, name: 'Mystery' },
  { id: 10764, name: 'Reality' },
  { id: 878, name: 'Sci-Fi' },
  { id: 10749, name: 'Romance' },
  { id: 0, name: 'Sports', isSports: true },
  { id: 10767, name: 'Talk' },
  { id: 53, name: 'Thriller' },
];

export const GENRE_NAMES: Record<number, string> = {
  28: 'Action',
  12: 'Adventure',
  16: 'Animation',
  35: 'Comedy',
  80: 'Crime',
  99: 'Documentary',
  18: 'Drama',
  10751: 'Family',
  14: 'Fantasy',
  36: 'History',
  27: 'Horror',
  10402: 'Music',
  9648: 'Mystery',
  10749: 'Romance',
  878: 'Sci-Fi',
  10759: 'Action & Adventure',
  10762: 'Kids',
  10764: 'Reality',
  10765: 'Sci-Fi & Fantasy',
  10767: 'Talk',
  10768: 'War & Politics',
  10770: 'TV Movie',
  53: 'Thriller',
  10752: 'War',
  37: 'Western',
};

export function getGenreTags(genreIds?: number[], limit = 3): string[] {
  if (!genreIds || genreIds.length === 0) return [];
  const tags: string[] = [];
  for (const id of genreIds) {
    const label = GENRE_NAMES[id];
    if (label && !tags.includes(label)) {
      tags.push(label);
      if (tags.length >= limit) break;
    }
  }
  return tags;
}

const ANILIST_TO_TMDB_GENRE_ID: Record<string, number> = {
  action: 28,
  adventure: 12,
  comedy: 35,
  drama: 18,
  fantasy: 14,
  horror: 27,
  music: 10402,
  mystery: 9648,
  romance: 10749,
  'sci-fi': 878,
  thriller: 53,
};

/**
 * Maps string genre names (e.g. from AniList) to closest TMDB genre IDs while
 * preserving Animation (16) for anime metadata guards when requested.
 */
export function mapGenreNamesToIds(names?: string[], includeAnimation = false): number[] {
  const ids: number[] = [];
  for (const name of names || []) {
    const id = ANILIST_TO_TMDB_GENRE_ID[name.trim().toLowerCase()];
    if (id && !ids.includes(id)) {
      ids.push(id);
    }
  }
  if (includeAnimation && !ids.includes(16)) {
    ids.push(16);
  }
  return ids;
}
