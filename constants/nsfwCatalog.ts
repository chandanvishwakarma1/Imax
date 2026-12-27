export type NsfwTabScope = 'all' | 'kdrama' | 'anime';

export interface NsfwCategoryDef {
  id: string;
  label: string;
  group: 'home' | 'anime-base-genre' | 'anime-genre' | 'anime-theme' | 'anime-fantasy' | 'kdrama';
  /** Optional TMDB search terms queried with include_adult=true */
  queries?: string[];
  /** Optional /discover endpoint spec */
  discover?: {
    media: 'movie' | 'tv';
    genres?: string;
    keywords?: string;
    language?: string;
    certCountry?: string;
    cert?: string;
    sortBy?: string;
    maxReleaseDate?: string;
    minVotes?: number;
    maxVotes?: number;
    minVoteAvg?: number;
  };
  /** Require explicit adult flag or NSFW keyword match on search results */
  requireExplicit?: boolean;
  /** Enforce Korean / Japanese Anime metadata filter if scoped */
  strictScope?: NsfwTabScope;
}

export interface NsfwRowSpec {
  id: string;
  title: string;
  categoryId: string;
  fixedTop?: boolean;
}

export const NSFW_HOME_CATEGORIES: NsfwCategoryDef[] = [
  {
    id: 'after-hours',
    label: 'After Hours',
    group: 'home',
    discover: { media: 'movie', certCountry: 'GB', cert: 'R18', sortBy: 'popularity.desc' },
    queries: ['after hours erotic', 'uncensored'],
    requireExplicit: true,
  },
  {
    id: 'steamy-romance',
    label: 'Steamy Romance',
    group: 'home',
    discover: { media: 'movie', keywords: '155477|190370|296608', genres: '10749' },
    queries: ['steamy romance', 'erotic romance'],
    requireExplicit: true,
  },
  {
    id: 'erotic-thrillers',
    label: 'Erotic Thrillers',
    group: 'home',
    discover: { media: 'movie', keywords: '155477|190370|296608', genres: '53' },
    queries: ['erotic thriller'],
    requireExplicit: true,
  },
  {
    id: 'erotic-dramas',
    label: 'Erotic Dramas',
    group: 'home',
    discover: { media: 'movie', keywords: '155477|190370|296608', genres: '18' },
    queries: ['erotic drama', 'erotica'],
    requireExplicit: true,
  },
  {
    id: 'forbidden-affairs',
    label: 'Forbidden Affairs',
    group: 'home',
    discover: { media: 'movie', keywords: '155477|190370', genres: '18,10749' },
    queries: ['affair erotic', 'forbidden'],
    requireExplicit: true,
  },
  {
    id: 'adult-comedies',
    label: 'Adult Comedies',
    group: 'home',
    discover: { media: 'movie', keywords: '155477|190370|296608', genres: '35' },
    queries: ['sex comedy', 'ecchi'],
    requireExplicit: true,
  },
  {
    id: 'intimate-relationships',
    label: 'Intimate Relationships',
    group: 'home',
    discover: { media: 'movie', certCountry: 'FR', cert: '18', genres: '18|10749' },
  },
  {
    id: 'seduction-desire',
    label: 'Seduction & Desire',
    group: 'home',
    discover: { media: 'movie', certCountry: 'US', cert: 'NC-17', genres: '18|53' },
    queries: ['seduction', 'desire erotic'],
    requireExplicit: true,
  },
  {
    id: 'mature-romance',
    label: 'Mature Romance',
    group: 'home',
    discover: { media: 'movie', certCountry: 'US', cert: 'NC-17', genres: '10749' },
  },
  {
    id: 'passionate-love-stories',
    label: 'Passionate Love Stories',
    group: 'home',
    discover: { media: 'movie', certCountry: 'ES', cert: '18', genres: '10749|18' },
  },
  {
    id: 'dangerous-attraction',
    label: 'Dangerous Attraction',
    group: 'home',
    discover: { media: 'movie', certCountry: 'DE', cert: '18', genres: '53|80' },
  },
  {
    id: 'adult-anthology',
    label: 'Adult Anthology',
    group: 'home',
    queries: ['erotic anthology', 'erotica stories', 'short erotic'],
    requireExplicit: true,
  },
  {
    id: 'uncensored-cinema',
    label: 'Uncensored Cinema',
    group: 'home',
    queries: ['uncensored', 'uncut'],
    requireExplicit: true,
    discover: { media: 'movie', certCountry: 'GB', cert: 'R18' },
  },
  {
    id: 'late-night-movies',
    label: 'Late-Night Movies',
    group: 'home',
    discover: { media: 'movie', keywords: '155477|190370', sortBy: 'popularity.desc' },
    queries: ['softcore', 'late night'],
    requireExplicit: true,
  },
  {
    id: 'taboo-romance',
    label: 'Taboo Romance',
    group: 'home',
    queries: ['taboo', 'forbidden affair'],
    requireExplicit: true,
    discover: { media: 'movie', keywords: '155477|190370' },
  },
  {
    id: 'trending-18',
    label: 'Trending 18+',
    group: 'home',
    discover: { media: 'movie', certCountry: 'GB', cert: 'R18', sortBy: 'popularity.desc' },
  },
  {
    id: 'newly-added-18',
    label: 'Newly Added 18+',
    group: 'home',
    discover: { media: 'movie', certCountry: 'US', cert: 'NC-17', sortBy: 'primary_release_date.desc', minVotes: 5 },
  },
  {
    id: 'european-after-dark',
    label: 'European After Dark',
    group: 'home',
    discover: { media: 'movie', certCountry: 'FR', cert: '18', sortBy: 'popularity.desc' },
  },
  {
    id: 'asian-erotic-cinema',
    label: 'Asian Erotic Cinema',
    group: 'home',
    discover: { media: 'movie', certCountry: 'IN', cert: 'A', sortBy: 'popularity.desc' },
  },
  {
    id: 'mature-series',
    label: 'Mature Series',
    group: 'home',
    queries: ['ecchi', 'erotic', 'hentai'],
    discover: { media: 'tv', sortBy: 'popularity.desc' },
    requireExplicit: true,
  },
  {
    id: 'dark-romance',
    label: 'Dark Romance',
    group: 'home',
    discover: { media: 'movie', certCountry: 'US', cert: 'NC-17', genres: '18,53' },
  },
  {
    id: 'period-romance',
    label: 'Period Romance',
    group: 'home',
    discover: { media: 'movie', certCountry: 'GB', cert: 'R18', genres: '36|10749' },
  },
  {
    id: 'cult-erotic-cinema',
    label: 'Cult Erotic Cinema',
    group: 'home',
    discover: { media: 'movie', keywords: '155477|190370', maxReleaseDate: '2010-12-31', sortBy: 'vote_count.desc' },
  },
  {
    id: 'top-rated-18',
    label: 'Top-Rated 18+',
    group: 'home',
    discover: { media: 'movie', certCountry: 'US', cert: 'NC-17', minVotes: 50, sortBy: 'vote_average.desc' },
  },
  {
    id: 'hidden-after-hours-gems',
    label: 'Hidden After-Hours Gems',
    group: 'home',
    discover: { media: 'movie', keywords: '155477|190370', minVotes: 10, maxVotes: 400, minVoteAvg: 6.2, sortBy: 'vote_average.desc' },
  },
];

export const NSFW_ANIME_CATEGORIES: NsfwCategoryDef[] = [
  // Standard + 18+ AniList Genres
  { id: 'anime-genre-action', label: 'Action', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-adventure', label: 'Adventure', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-comedy', label: 'Comedy', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-drama', label: 'Drama', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-ecchi', label: 'Ecchi', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-fantasy', label: 'Fantasy', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-hentai', label: 'Hentai (18+)', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-horror', label: 'Horror', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-mahou-shoujo', label: 'Mahou Shoujo', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-mecha', label: 'Mecha', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-music', label: 'Music', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-mystery', label: 'Mystery', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-psychological', label: 'Psychological', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-romance', label: 'Romance', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-scifi', label: 'Sci-Fi', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-slice-of-life', label: 'Slice of Life', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-sports', label: 'Sports', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-supernatural', label: 'Supernatural', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-thriller', label: 'Thriller', group: 'anime-base-genre', strictScope: 'anime' },
  // 18+ NSFW AniList Genres & Themes
  { id: 'anime-genre-rape', label: 'Rape', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-bondage', label: 'Bondage', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-sex-toys', label: 'Sex Toys', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-female-harem', label: 'Female Harem', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-harem', label: 'Harem', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-large-breasts', label: 'Large Breasts', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-flat-chest', label: 'Flat Chest', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-nudity', label: 'Nudity', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-ahegao', label: 'Ahegao', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-anal-sex', label: 'Anal Sex', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-boobjob', label: 'Boobjob', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-fellatio', label: 'Fellatio', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-handjob', label: 'Handjob', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-nakadashi', label: 'Nakadashi', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-group-sex', label: 'Group Sex', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-threesome', label: 'Threesome', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-netorare', label: 'Netorare', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-defloration', label: 'Defloration', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-lactation', label: 'Lactation', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-public-sex', label: 'Public Sex', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-exhibitionism', label: 'Exhibitionism', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-femdom', label: 'Femdom', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-swapping', label: 'Swapping', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-tentacles', label: 'Tentacles', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-futanari', label: 'Futanari', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-masturbation', label: 'Masturbation', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-prostitution', label: 'Prostitution', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-virginity', label: 'Virginity', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-milf', label: 'MILF', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-succubus', label: 'Succubus', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-monster-girl', label: 'Monster Girl', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-maids', label: 'Maids', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-office-lady', label: 'Office Lady', group: 'anime-base-genre', strictScope: 'anime' },
  { id: 'anime-genre-yuri', label: 'Yuri', group: 'anime-base-genre', strictScope: 'anime' },

  { id: 'hentai', label: 'Hentai', group: 'anime-genre', queries: ['hentai', 'ecchi'], discover: { media: 'movie', language: 'ja', genres: '16', certCountry: 'JP', cert: 'R18+' }, strictScope: 'anime' },
  { id: 'uncensored-hentai', label: 'Uncensored Hentai', group: 'anime-genre', queries: ['uncensored', 'hentai'], discover: { media: 'movie', language: 'ja', genres: '16', certCountry: 'JP', cert: 'R18+', sortBy: 'vote_count.desc' }, strictScope: 'anime' },
  { id: 'ecchi', label: 'Ecchi', group: 'anime-genre', queries: ['ecchi', 'harem'], discover: { media: 'tv', language: 'ja', genres: '16', sortBy: 'popularity.desc' }, strictScope: 'anime' },
  { id: 'erotic-anime', label: 'Erotic Anime', group: 'anime-genre', queries: ['erotic', 'ecchi'], discover: { media: 'movie', language: 'ja', genres: '16', certCountry: 'JP', cert: 'R18+' }, strictScope: 'anime' },
  { id: 'adult-anime-movies', label: 'Adult Anime Movies', group: 'anime-genre', discover: { media: 'movie', language: 'ja', genres: '16', certCountry: 'JP', cert: 'R18+' }, strictScope: 'anime' },
  { id: 'adult-anime-ovas', label: 'Adult Anime OVAs', group: 'anime-genre', queries: ['ova', 'hentai'], discover: { media: 'movie', language: 'ja', genres: '16', certCountry: 'JP', cert: 'R18+', maxVotes: 300 }, strictScope: 'anime' },
  { id: 'hentai-anthologies', label: 'Hentai Anthologies', group: 'anime-genre', queries: ['hentai', 'anthology'], discover: { media: 'movie', language: 'ja', genres: '16', certCountry: 'JP', cert: 'R18+' }, strictScope: 'anime' },
  { id: 'anime-erotic-romance', label: 'Erotic Romance', group: 'anime-genre', discover: { media: 'movie', language: 'ja', genres: '16,10749', certCountry: 'JP', cert: 'R18+' }, strictScope: 'anime' },
  { id: 'dark-erotic-fantasy', label: 'Dark Erotic Fantasy', group: 'anime-genre', discover: { media: 'movie', language: 'ja', genres: '16,14', certCountry: 'JP', cert: 'R18+' }, strictScope: 'anime' },
  { id: 'supernatural-erotica', label: 'Supernatural Erotica', group: 'anime-genre', queries: ['demon', 'vampire'], discover: { media: 'movie', language: 'ja', genres: '16,14', certCountry: 'JP', cert: 'R18+' }, strictScope: 'anime' },
  { id: 'adult-scifi-anime', label: 'Adult Sci-Fi', group: 'anime-genre', discover: { media: 'movie', language: 'ja', genres: '16,878', certCountry: 'JP', cert: 'R18+' }, strictScope: 'anime' },
  { id: 'erotic-horror-anime', label: 'Erotic Horror', group: 'anime-genre', discover: { media: 'movie', language: 'ja', genres: '16,27', certCountry: 'JP', cert: 'R18+' }, strictScope: 'anime' },
  { id: 'adult-comedy-anime', label: 'Adult Comedy', group: 'anime-genre', discover: { media: 'tv', language: 'ja', genres: '16,35', sortBy: 'popularity.desc' }, queries: ['ecchi'], strictScope: 'anime' },
  { id: 'adult-drama-anime', label: 'Adult Drama', group: 'anime-genre', discover: { media: 'movie', language: 'ja', genres: '16,18', certCountry: 'JP', cert: 'R18+' }, strictScope: 'anime' },
  { id: 'erotic-thrillers-anime', label: 'Erotic Thrillers', group: 'anime-genre', discover: { media: 'movie', language: 'ja', genres: '16,53', certCountry: 'JP', cert: 'R18+' }, strictScope: 'anime' },

  // Relationship themes
  { id: 'yuri-hentai', label: 'Yuri Hentai', group: 'anime-theme', queries: ['yuri', 'girls love'], strictScope: 'anime' },
  { id: 'yaoi-hentai', label: 'Yaoi Hentai', group: 'anime-theme', queries: ['yaoi', 'boys love', 'bl'], strictScope: 'anime' },
  { id: 'anime-forbidden-romance', label: 'Forbidden Romance', group: 'anime-theme', queries: ['forbidden', 'affair'], discover: { media: 'movie', language: 'ja', genres: '16,10749', certCountry: 'JP', cert: 'R18+' }, strictScope: 'anime' },
  { id: 'anime-secret-affairs', label: 'Secret Affairs', group: 'anime-theme', queries: ['secret', 'wife'], discover: { media: 'movie', language: 'ja', genres: '16,18', certCountry: 'JP', cert: 'R18+' }, strictScope: 'anime' },
  { id: 'anime-taboo-romance', label: 'Taboo Romance', group: 'anime-theme', queries: ['taboo', 'sister'], discover: { media: 'movie', language: 'ja', genres: '16', certCountry: 'JP', cert: 'R18+' }, strictScope: 'anime' },
  { id: 'anime-love-triangles', label: 'Adult Love Triangles', group: 'anime-theme', queries: ['harem', 'triangle'], strictScope: 'anime' },
  { id: 'anime-mature-relationships', label: 'Mature Relationships', group: 'anime-theme', discover: { media: 'movie', language: 'ja', genres: '16,18', certCountry: 'JP', cert: 'R18+' }, strictScope: 'anime' },
  { id: 'anime-seduction-stories', label: 'Seduction Stories', group: 'anime-theme', queries: ['seduction', 'succubus'], strictScope: 'anime' },
  { id: 'anime-passionate-romance', label: 'Passionate Romance', group: 'anime-theme', queries: ['passion', 'romance'], discover: { media: 'movie', language: 'ja', genres: '16,10749', certCountry: 'JP', cert: 'R18+' }, strictScope: 'anime' },
  { id: 'anime-complicated-affairs', label: 'Complicated Affairs', group: 'anime-theme', queries: ['affair', 'cheating'], discover: { media: 'movie', language: 'ja', genres: '16,18', certCountry: 'JP', cert: 'R18+' }, strictScope: 'anime' },

  // Fantasy & settings
  { id: 'fantasy-hentai', label: 'Fantasy Hentai', group: 'anime-fantasy', queries: ['fantasy', 'magic'], discover: { media: 'movie', language: 'ja', genres: '16,14', certCountry: 'JP', cert: 'R18+' }, strictScope: 'anime' },
  { id: 'isekai-hentai', label: 'Isekai Hentai', group: 'anime-fantasy', queries: ['isekai', 'another world'], strictScope: 'anime' },
  { id: 'monster-fantasy', label: 'Monster Fantasy', group: 'anime-fantasy', queries: ['monster', 'tentacle'], strictScope: 'anime' },
  { id: 'demon-fantasy', label: 'Demon Fantasy', group: 'anime-fantasy', queries: ['demon', 'devil'], strictScope: 'anime' },
  { id: 'magical-romance', label: 'Magical Romance', group: 'anime-fantasy', queries: ['magic', 'witch'], strictScope: 'anime' },
  { id: 'cyberpunk-erotica', label: 'Cyberpunk Erotica', group: 'anime-fantasy', discover: { media: 'movie', language: 'ja', genres: '16,878', certCountry: 'JP', cert: 'R18+' }, strictScope: 'anime' },
  { id: 'historical-erotica', label: 'Historical Erotica', group: 'anime-fantasy', queries: ['ninja', 'samurai'], strictScope: 'anime' },
  { id: 'gothic-romance', label: 'Gothic Romance', group: 'anime-fantasy', queries: ['vampire', 'gothic'], strictScope: 'anime' },
  { id: 'supernatural-romance', label: 'Supernatural Romance', group: 'anime-fantasy', queries: ['supernatural', 'spirit'], strictScope: 'anime' },
  { id: 'adult-adventure', label: 'Adult Adventure', group: 'anime-fantasy', discover: { media: 'movie', language: 'ja', genres: '16,12', certCountry: 'JP', cert: 'R18+' }, strictScope: 'anime' },
  { id: 'anime-recently-added', label: 'Recently Added Adult Anime', group: 'anime-genre', discover: { media: 'movie', language: 'ja', genres: '16', certCountry: 'JP', cert: 'R18+', sortBy: 'primary_release_date.desc' }, strictScope: 'anime' },
  { id: 'anime-classic-adult', label: 'Classic Adult Anime', group: 'anime-genre', discover: { media: 'movie', language: 'ja', genres: '16', certCountry: 'JP', cert: 'R18+', maxReleaseDate: '2010-12-31', sortBy: 'vote_count.desc' }, strictScope: 'anime' },
  { id: 'anime-top-rated-18', label: 'Top-Rated 18+ Anime', group: 'anime-genre', discover: { media: 'movie', language: 'ja', genres: '16', certCountry: 'JP', cert: 'R18+', minVotes: 20, sortBy: 'vote_average.desc' }, strictScope: 'anime' },
  { id: 'anime-hidden-gems-18', label: 'Hidden Adult Gems', group: 'anime-genre', discover: { media: 'movie', language: 'ja', genres: '16', certCountry: 'JP', cert: 'R18+', minVotes: 5, maxVotes: 250, sortBy: 'vote_average.desc' }, strictScope: 'anime' },
];

export const NSFW_KDRAMA_CATEGORIES: NsfwCategoryDef[] = [
  { id: 'steamy-kdramas', label: 'Steamy K-Dramas', group: 'kdrama', discover: { media: 'movie', language: 'ko', certCountry: 'KR', cert: '19', genres: '10749' }, strictScope: 'kdrama' },
  { id: 'korean-erotic-films', label: 'Korean Erotic Films', group: 'kdrama', discover: { media: 'movie', language: 'ko', keywords: '155477|190370|296608', certCountry: 'KR', cert: '19' }, strictScope: 'kdrama' },
  { id: 'mature-korean-romance', label: 'Mature Korean Romance', group: 'kdrama', discover: { media: 'movie', language: 'ko', certCountry: 'KR', cert: '19', genres: '10749,18' }, strictScope: 'kdrama' },
  { id: 'ko-forbidden-affairs', label: 'Forbidden Affairs', group: 'kdrama', discover: { media: 'movie', language: 'ko', certCountry: 'KR', cert: '19', genres: '18' }, strictScope: 'kdrama' },
  { id: 'ko-no-strings', label: 'No-Strings Relationships', group: 'kdrama', discover: { media: 'movie', language: 'ko', certCountry: 'KR', cert: '19', genres: '10749|35' }, strictScope: 'kdrama' },
  { id: 'ko-adult-relationship', label: 'Adult Relationship Dramas', group: 'kdrama', discover: { media: 'movie', language: 'ko', certCountry: 'KR', cert: '19', genres: '18', sortBy: 'vote_count.desc' }, strictScope: 'kdrama' },
  { id: 'intimate-korean-cinema', label: 'Intimate Korean Cinema', group: 'kdrama', discover: { media: 'movie', language: 'ko', certCountry: 'KR', cert: '19', sortBy: 'popularity.desc' }, strictScope: 'kdrama' },
  { id: 'ko-passionate-romance', label: 'Passionate Romance', group: 'kdrama', discover: { media: 'movie', language: 'ko', certCountry: 'KR', cert: '19', genres: '10749' }, strictScope: 'kdrama' },
  { id: 'ko-secret-relationships', label: 'Secret Relationships', group: 'kdrama', discover: { media: 'movie', language: 'ko', certCountry: 'KR', cert: '19', genres: '18|9648' }, strictScope: 'kdrama' },
  { id: 'ko-erotic-thrillers', label: 'Korean Erotic Thrillers', group: 'kdrama', discover: { media: 'movie', language: 'ko', certCountry: 'KR', cert: '19', genres: '53|80' }, strictScope: 'kdrama' },
  { id: 'ko-mature-love', label: 'Mature Love Stories', group: 'kdrama', discover: { media: 'movie', language: 'ko', certCountry: 'KR', cert: '19', genres: '10749', sortBy: 'vote_average.desc', minVotes: 20 }, strictScope: 'kdrama' },
  { id: 'ko-complicated-rel', label: 'Complicated Relationships', group: 'kdrama', discover: { media: 'movie', language: 'ko', certCountry: 'KR', cert: '19', genres: '18,53' }, strictScope: 'kdrama' },
  { id: 'ko-late-night', label: 'Late-Night Korean Cinema', group: 'kdrama', discover: { media: 'movie', language: 'ko', certCountry: 'KR', cert: '19', sortBy: 'popularity.desc' }, strictScope: 'kdrama' },
  { id: 'ko-adult-romcom', label: 'Adult Romantic Comedies', group: 'kdrama', discover: { media: 'movie', language: 'ko', certCountry: 'KR', cert: '19', genres: '35,10749' }, strictScope: 'kdrama' },
  { id: 'ko-premieres', label: 'Mature K-Drama Premieres', group: 'kdrama', discover: { media: 'movie', language: 'ko', certCountry: 'KR', cert: '19', sortBy: 'primary_release_date.desc', minVotes: 5 }, strictScope: 'kdrama' },
  { id: 'ko-historical-romance', label: 'Historical Korean Romance', group: 'kdrama', discover: { media: 'movie', language: 'ko', certCountry: 'KR', cert: '19', genres: '36|18' }, strictScope: 'kdrama' },
  { id: 'ko-hidden-gems', label: 'Hidden Korean Gems', group: 'kdrama', discover: { media: 'movie', language: 'ko', certCountry: 'KR', cert: '19', minVotes: 10, maxVotes: 300, sortBy: 'vote_average.desc' }, strictScope: 'kdrama' },
  { id: 'ko-top-rated', label: 'Top-Rated Mature K-Dramas', group: 'kdrama', discover: { media: 'movie', language: 'ko', certCountry: 'KR', cert: '19', minVotes: 50, sortBy: 'vote_average.desc' }, strictScope: 'kdrama' },
];

export const ALL_NSFW_CATEGORIES: NsfwCategoryDef[] = [
  ...NSFW_HOME_CATEGORIES,
  ...NSFW_ANIME_CATEGORIES,
  ...NSFW_KDRAMA_CATEGORIES,
];

export const NSFW_CATEGORY_BY_ID: Record<string, NsfwCategoryDef> = Object.fromEntries(
  ALL_NSFW_CATEGORIES.map((c) => [c.id, c])
);

export const HOME_NSFW_FIXED_ROWS: NsfwRowSpec[] = [
  { id: 'after-hours', title: 'After Hours', categoryId: 'after-hours', fixedTop: true },
  { id: 'trending-18', title: 'Trending 18+', categoryId: 'trending-18', fixedTop: true },
  { id: 'newly-added-18', title: 'Newly Added', categoryId: 'newly-added-18', fixedTop: true },
  { id: 'erotic-thrillers', title: 'Erotic Thrillers', categoryId: 'erotic-thrillers', fixedTop: true },
  { id: 'steamy-romance', title: 'Steamy Romance', categoryId: 'steamy-romance', fixedTop: true },
];

export const HOME_NSFW_ROTATING_ROWS: NsfwRowSpec[] = [
  { id: 'forbidden-affairs', title: 'Forbidden Affairs', categoryId: 'forbidden-affairs' },
  { id: 'uncensored-cinema', title: 'Uncensored Editions', categoryId: 'uncensored-cinema' },
  { id: 'european-after-dark', title: 'European After Dark', categoryId: 'european-after-dark' },
  { id: 'asian-erotic-cinema', title: 'Asian Erotic Cinema', categoryId: 'asian-erotic-cinema' },
  { id: 'mature-series', title: 'Mature Series', categoryId: 'mature-series' },
  { id: 'dark-romance', title: 'Dark Romance', categoryId: 'dark-romance' },
  { id: 'adult-comedies', title: 'Adult Comedies', categoryId: 'adult-comedies' },
  { id: 'period-romance', title: 'Period Romance', categoryId: 'period-romance' },
  { id: 'adult-anthology', title: 'Erotic Anthologies', categoryId: 'adult-anthology' },
  { id: 'seduction-desire', title: 'Psychological Seduction', categoryId: 'seduction-desire' },
  { id: 'cult-erotic-cinema', title: 'Cult Erotic Cinema', categoryId: 'cult-erotic-cinema' },
  { id: 'top-rated-18', title: 'Top-Rated 18+', categoryId: 'top-rated-18' },
  { id: 'hidden-after-hours-gems', title: 'Hidden After-Hours Gems', categoryId: 'hidden-after-hours-gems' },
  { id: 'late-night-movies', title: 'Late-Night Movies', categoryId: 'late-night-movies' },
  { id: 'taboo-romance', title: 'Taboo Romance', categoryId: 'taboo-romance' },
];

export const ANIME_NSFW_FIXED_ROWS: NsfwRowSpec[] = [
  { id: 'ecchi', title: 'Trending 18+ Anime', categoryId: 'ecchi', fixedTop: true },
  { id: 'uncensored-hentai', title: 'Uncensored Releases', categoryId: 'uncensored-hentai', fixedTop: true },
  { id: 'anime-recently-added', title: 'Recently Added', categoryId: 'anime-recently-added', fixedTop: true },
  { id: 'hentai', title: 'Hentai Collection', categoryId: 'hentai', fixedTop: true },
  { id: 'adult-anime-movies', title: 'Adult Anime Movies', categoryId: 'adult-anime-movies', fixedTop: true },
];

export const ANIME_NSFW_ROTATING_ROWS: NsfwRowSpec[] = [
  { id: 'adult-anime-ovas', title: 'Adult Anime OVAs', categoryId: 'adult-anime-ovas' },
  { id: 'yuri-hentai', title: 'Yuri Adult Anime', categoryId: 'yuri-hentai' },
  { id: 'yaoi-hentai', title: 'Yaoi Adult Anime', categoryId: 'yaoi-hentai' },
  { id: 'fantasy-hentai', title: 'Adult Fantasy', categoryId: 'fantasy-hentai' },
  { id: 'anime-erotic-romance', title: 'Erotic Romance', categoryId: 'anime-erotic-romance' },
  { id: 'adult-scifi-anime', title: 'Adult Sci-Fi', categoryId: 'adult-scifi-anime' },
  { id: 'dark-erotic-fantasy', title: 'Dark Fantasy', categoryId: 'dark-erotic-fantasy' },
  { id: 'historical-erotica', title: 'Historical Erotica', categoryId: 'historical-erotica' },
  { id: 'adult-comedy-anime', title: 'Adult Comedy', categoryId: 'adult-comedy-anime' },
  { id: 'hentai-anthologies', title: 'Hentai Anthologies', categoryId: 'hentai-anthologies' },
  { id: 'anime-hidden-gems-18', title: 'Hidden Adult Gems', categoryId: 'anime-hidden-gems-18' },
  { id: 'anime-classic-adult', title: 'Classic Adult Anime', categoryId: 'anime-classic-adult' },
  { id: 'anime-top-rated-18', title: 'Top-Rated 18+ Anime', categoryId: 'anime-top-rated-18' },
  { id: 'isekai-hentai', title: 'Isekai Adult Anime', categoryId: 'isekai-hentai' },
  { id: 'demon-fantasy', title: 'Demon Fantasy', categoryId: 'demon-fantasy' },
  { id: 'supernatural-erotica', title: 'Supernatural Erotica', categoryId: 'supernatural-erotica' },
  { id: 'gothic-romance', title: 'Gothic Romance', categoryId: 'gothic-romance' },
  { id: 'cyberpunk-erotica', title: 'Cyberpunk Erotica', categoryId: 'cyberpunk-erotica' },
  { id: 'monster-fantasy', title: 'Monster Fantasy', categoryId: 'monster-fantasy' },
  { id: 'erotic-horror-anime', title: 'Erotic Horror', categoryId: 'erotic-horror-anime' },
];

export const KDRAMA_NSFW_FIXED_ROWS: NsfwRowSpec[] = [
  { id: 'intimate-korean-cinema', title: 'Korean After Hours', categoryId: 'intimate-korean-cinema', fixedTop: true },
  { id: 'steamy-kdramas', title: 'Steamy K-Romance', categoryId: 'steamy-kdramas', fixedTop: true },
  { id: 'korean-erotic-films', title: 'Korean Erotic Films', categoryId: 'korean-erotic-films', fixedTop: true },
  { id: 'ko-forbidden-affairs', title: 'Forbidden Love', categoryId: 'ko-forbidden-affairs', fixedTop: true },
  { id: 'ko-erotic-thrillers', title: 'Korean Erotic Thrillers', categoryId: 'ko-erotic-thrillers', fixedTop: true },
];

export const KDRAMA_NSFW_ROTATING_ROWS: NsfwRowSpec[] = [
  { id: 'ko-adult-relationship', title: 'Adult Relationship Dramas', categoryId: 'ko-adult-relationship' },
  { id: 'ko-premieres', title: 'Mature K-Drama Premieres', categoryId: 'ko-premieres' },
  { id: 'ko-no-strings', title: 'No-Strings Romance', categoryId: 'ko-no-strings' },
  { id: 'ko-adult-romcom', title: 'Mature Romantic Comedies', categoryId: 'ko-adult-romcom' },
  { id: 'ko-complicated-rel', title: 'Dark Korean Romance', categoryId: 'ko-complicated-rel' },
  { id: 'ko-historical-romance', title: 'Historical Korean Romance', categoryId: 'ko-historical-romance' },
  { id: 'ko-late-night', title: 'Korean Film Night', categoryId: 'ko-late-night' },
  { id: 'ko-hidden-gems', title: 'Hidden Korean Gems', categoryId: 'ko-hidden-gems' },
  { id: 'ko-top-rated', title: 'Top-Rated Mature K-Dramas', categoryId: 'ko-top-rated' },
  { id: 'ko-secret-relationships', title: 'Secret Relationships', categoryId: 'ko-secret-relationships' },
  { id: 'ko-passionate-romance', title: 'Passionate Romance', categoryId: 'ko-passionate-romance' },
  { id: 'mature-korean-romance', title: 'Mature Korean Romance', categoryId: 'mature-korean-romance' },
];

/** Deterministically picks `count` daily-rotated rows from `pool` so 10-15 rows show at a time. */
export function selectDailyNsfwRows(
  pool: NsfwRowSpec[],
  count: number,
  seed: number
): NsfwRowSpec[] {
  if (pool.length <= count) return pool;
  const dayOffset = Math.floor(Date.now() / (1000 * 60 * 60 * 24));
  const start = Math.abs(dayOffset + seed) % pool.length;
  const picked: NsfwRowSpec[] = [];
  for (let i = 0; i < count; i += 1) {
    picked.push(pool[(start + i * 3) % pool.length]);
  }
  // Deduplicate in case stride hits same element on small pools
  const seen = new Set<string>();
  const unique: NsfwRowSpec[] = [];
  for (const row of picked) {
    if (!seen.has(row.id)) {
      seen.add(row.id);
      unique.push(row);
    }
  }
  for (const row of pool) {
    if (unique.length >= count) break;
    if (!seen.has(row.id)) {
      seen.add(row.id);
      unique.push(row);
    }
  }
  return unique;
}
