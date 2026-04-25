// Environment variable for TMDB API token (should be stored securely)
const TMDB_API_TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiIyYzNhNGNhMTAwZGFiMjVjYjQ4YmFjNDgxMGRlYjhlZCIsIm5iZiI6MTc3NjkyMTA1Ny43Nywic3ViIjoiNjllOWE5ZTFiNTA1YjFkZTMwNmIxZWQ0Iiwic2NvcGVzIjpbImFwaV9yZWFkIl0sInZlcnNpb24iOjF9.J6m4KIpfPKa9QfjEB-pEZd-Gpv2RZ7ItFcop5LSNurg';
const TMDB_BASE_URL = 'https://api.themoviedb.org/3';

// Type definitions for API response
export interface Provider {
    display_priorities: Record<string, number>;
    display_priority: number;
    logo_path: string;
    provider_name: string;
    provider_id: number;
}

export interface ProvidersResponse {
    results: Provider[];
}

export interface ContentItem {
    id: number;
    title: string;
    overview: string;
    poster_path: string;
    release_date?: string;
    vote_average: number;
    vote_count: number;
    genre_ids: number[];
    media_type: 'movie' | 'tv';
    first_air_date?: string;
    name?: string;
}

// Custom error class for API errors
export class APIError extends Error {
    constructor(message: string, public statusCode?: number) {
        super(message);
        this.name = 'APIError';
    }
}

/**
 * Fetches movie watch providers from TMDB API
 * @returns Promise<Provider[]> - Array of unique providers
 * @throws {APIError} - When API request fails
 */
export const providers = async (): Promise<Provider[]> => {
    try {
        const response = await fetch(`${TMDB_BASE_URL}/watch/providers/movie`, {
            method: "GET",
            headers: {
                'accept': 'application/json',
                'Authorization': `Bearer ${TMDB_API_TOKEN}`
            }
        });

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new APIError(
                errorData.status_message || `HTTP Error: ${response.status}`,
                response.status
            );
        }

        const data: ProvidersResponse = await response.json();
        
        // Deduplicate providers by provider_id
        const uniqueProviders = Array.from(
            new Map(data.results.map(provider => [provider.provider_id, provider])).values()
        );

        return uniqueProviders;
    } catch (error) {
        if (error instanceof APIError) {
            throw error;
        }
        
        // Handle network errors or other issues
        if (error instanceof TypeError && error.message.includes('fetch')) {
            throw new APIError('Network error. Please check your internet connection.');
        }
        
        throw new APIError('Failed to fetch providers. Please try again later.');
    }
};

/**
 * Search providers by name
 * @param providers - Array of providers to search
 * @param query - Search query string
 * @returns Filtered array of providers matching the query
 */
export const searchProviders = (providers: Provider[], query: string): Provider[] => {
    if (!query.trim()) return providers;
    
    const normalizedQuery = query.toLowerCase().trim();
    return providers.filter(provider => 
        provider.provider_name.toLowerCase().includes(normalizedQuery)
    );
};

/**
 * Fetch content available on a specific provider
 * @param providerId - The provider ID to fetch content for
 * @param mediaType - Type of content to fetch ('movie' or 'tv')
 * @param page - Page number to fetch (default: 1)
 * @returns Promise<{ items: ContentItem[], totalPages: number, totalResults: number }> - Content items and pagination info
 */
export const getProviderContent = async (providerId: number, mediaType: 'movie' | 'tv' = 'movie', page: number = 1): Promise<{ items: ContentItem[], totalPages: number, totalResults: number }> => {
    try {
        const response = await fetch(
            `${TMDB_BASE_URL}/discover/${mediaType}?watch_region=US&with_watch_providers=${providerId}&language=en-US&page=${page}`,
            {
                method: "GET",
                headers: {
                    'accept': 'application/json',
                    'Authorization': `Bearer ${TMDB_API_TOKEN}`
                }
            }
        );

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new APIError(
                errorData.status_message || `HTTP Error: ${response.status}`,
                response.status
            );
        }

        const data = await response.json();
        
        // Transform TMDB response to our ContentItem format
        const contentItems: ContentItem[] = data.results.map((item: any) => ({
            id: item.id,
            title: item.title || item.name,
            overview: item.overview || 'No description available',
            poster_path: item.poster_path,
            release_date: item.release_date || item.first_air_date,
            vote_average: item.vote_average || 0,
            vote_count: item.vote_count || 0,
            genre_ids: item.genre_ids || [],
            media_type: mediaType,
            first_air_date: item.first_air_date,
            name: item.name
        }));

        return {
            items: contentItems,
            totalPages: data.total_pages,
            totalResults: data.total_results
        };
    } catch (error) {
        if (error instanceof APIError) {
            throw error;
        }
        
        if (error instanceof TypeError && error.message.includes('fetch')) {
            throw new APIError('Network error. Please check your internet connection.');
        }
        
        throw new APIError('Failed to fetch provider content. Please try again later.');
    }
};

/**
 * Fetch all content (movies and TV shows) for a provider with pagination
 * @param providerId - The provider ID to fetch content for
 * @param maxPages - Maximum number of pages to fetch per media type (default: 5, max: 20)
 * @returns Promise<{ items: ContentItem[], hasMore: boolean, totalResults: number }> - Content items and pagination info
 */
export const getAllProviderContent = async (providerId: number, maxPages: number = 5): Promise<{ items: ContentItem[], hasMore: boolean, totalResults: number }> => {
    try {
        // Fetch first page of movies and TV shows
        const [moviesPage1, tvShowsPage1] = await Promise.all([
            getProviderContent(providerId, 'movie', 1),
            getProviderContent(providerId, 'tv', 1)
        ]);
        
        // Fetch additional pages if available
        const totalPages = Math.min(Math.max(moviesPage1.totalPages, tvShowsPage1.totalPages), maxPages);
        const allMovies = [...moviesPage1.items];
        const allTvShows = [...tvShowsPage1.items];
        
        // Fetch additional pages (in parallel batches)
        for (let page = 2; page <= totalPages; page++) {
            const [moviesPage, tvShowsPage] = await Promise.all([
                getProviderContent(providerId, 'movie', page),
                getProviderContent(providerId, 'tv', page)
            ]);
            allMovies.push(...moviesPage.items);
            allTvShows.push(...tvShowsPage.items);
        }
        
        return {
            items: [...allMovies, ...allTvShows],
            hasMore: moviesPage1.totalPages > maxPages || tvShowsPage1.totalPages > maxPages,
            totalResults: moviesPage1.totalResults + tvShowsPage1.totalResults
        };
    } catch (error) {
        throw error;
    }
};

/**
 * Fetch more content for a provider (for infinite scroll)
 * @param providerId - The provider ID to fetch content for
 * @param currentPage - Current page number
 * @param mediaType - Type of content to fetch ('movie' or 'tv', or 'all')
 * @returns Promise<{ items: ContentItem[], hasMore: boolean }> - New content items and pagination info
 */
export const getMoreProviderContent = async (
    providerId: number, 
    currentPage: number, 
    mediaType: 'movie' | 'tv' | 'all' = 'all'
): Promise<{ items: ContentItem[], hasMore: boolean }> => {
    try {
        const nextPage = currentPage + 1;
        
        if (mediaType === 'all') {
            const [moviesPage, tvShowsPage] = await Promise.all([
                getProviderContent(providerId, 'movie', nextPage),
                getProviderContent(providerId, 'tv', nextPage)
            ]);
            
            return {
                items: [...moviesPage.items, ...tvShowsPage.items],
                hasMore: moviesPage.totalPages > nextPage || tvShowsPage.totalPages > nextPage
            };
        } else {
            const page = await getProviderContent(providerId, mediaType, nextPage);
            return {
                items: page.items,
                hasMore: page.totalPages > nextPage
            };
        }
    } catch (error) {
        throw error;
    }
};

/**
 * Search for movies and TV shows by query
 * @param query - Search query string
 * @param page - Page number (default: 1)
 * @returns Promise<{ items: ContentItem[], totalPages: number, totalResults: number }> - Search results
 */
export const searchContent = async (query: string, page: number = 1): Promise<{ items: ContentItem[], totalPages: number, totalResults: number }> => {
    try {
        if (!query.trim()) {
            return { items: [], totalPages: 0, totalResults: 0 };
        }

        const response = await fetch(
            `${TMDB_BASE_URL}/search/multi?query=${encodeURIComponent(query)}&include_adult=false&language=en-US&page=${page}`,
            {
                method: "GET",
                headers: {
                    'accept': 'application/json',
                    'Authorization': `Bearer ${TMDB_API_TOKEN}`
                }
            }
        );

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new APIError(
                errorData.status_message || `HTTP Error: ${response.status}`,
                response.status
            );
        }

        const data = await response.json();
        
        // Filter and transform results to only include movies and TV shows
        const contentItems: ContentItem[] = data.results
            .filter((item: any) => item.media_type === 'movie' || item.media_type === 'tv')
            .map((item: any) => ({
                id: item.id,
                title: item.title || item.name || 'Unknown',
                overview: item.overview || 'No description available',
                poster_path: item.poster_path,
                release_date: item.release_date || item.first_air_date,
                vote_average: item.vote_average || 0,
                vote_count: item.vote_count || 0,
                genre_ids: item.genre_ids || [],
                media_type: item.media_type as 'movie' | 'tv',
                first_air_date: item.first_air_date,
                name: item.name
            }));

        return {
            items: contentItems,
            totalPages: data.total_pages,
            totalResults: data.total_results
        };
    } catch (error) {
        if (error instanceof APIError) {
            throw error;
        }
        
        if (error instanceof TypeError && error.message.includes('fetch')) {
            throw new APIError('Network error. Please check your internet connection.');
        }
        
        throw new APIError('Failed to search content. Please try again later.');
    }
};

/**
 * Get more search results (for pagination)
 * @param query - Search query string
 * @param currentPage - Current page number
 * @returns Promise<{ items: ContentItem[], hasMore: boolean }> - More search results
 */
export const getMoreSearchResults = async (
    query: string,
    currentPage: number
): Promise<{ items: ContentItem[], hasMore: boolean }> => {
    try {
        const result = await searchContent(query, currentPage + 1);
        return {
            items: result.items,
            hasMore: result.totalPages > currentPage + 1
        };
    } catch (error) {
        throw error;
    }
};

/**
 * Fetch trending movies and TV shows
 * @param timeWindow - Time window for trending ('day' or 'week')
 * @returns Promise<ContentItem[]> - Array of trending content
 */
export const getTrending = async (timeWindow: 'day' | 'week' = 'week'): Promise<ContentItem[]> => {
    try {
        const response = await fetch(
            `${TMDB_BASE_URL}/trending/all/${timeWindow}?language=en-US`,
            {
                method: "GET",
                headers: {
                    'accept': 'application/json',
                    'Authorization': `Bearer ${TMDB_API_TOKEN}`
                }
            }
        );

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new APIError(
                errorData.status_message || `HTTP Error: ${response.status}`,
                response.status
            );
        }

        const data = await response.json();
        
        // Filter and transform results to only include movies and TV shows
        const contentItems: ContentItem[] = data.results
            .filter((item: any) => item.media_type === 'movie' || item.media_type === 'tv')
            .map((item: any) => ({
                id: item.id,
                title: item.title || item.name || 'Unknown',
                overview: item.overview || 'No description available',
                poster_path: item.poster_path,
                release_date: item.release_date || item.first_air_date,
                vote_average: item.vote_average || 0,
                vote_count: item.vote_count || 0,
                genre_ids: item.genre_ids || [],
                media_type: item.media_type as 'movie' | 'tv',
                first_air_date: item.first_air_date,
                name: item.name
            }));

        return contentItems;
    } catch (error) {
        if (error instanceof APIError) {
            throw error;
        }
        
        if (error instanceof TypeError && error.message.includes('fetch')) {
            throw new APIError('Network error. Please check your internet connection.');
        }
        
        throw new APIError('Failed to fetch trending content. Please try again later.');
    }
};

/**
 * Fetch top 10 content on Netflix
 * @returns Promise<ContentItem[]> - Top 10 Netflix content
 */
export const getNetflixTop10 = async (): Promise<ContentItem[]> => {
    try {
        // Netflix provider ID is 8
        const response = await fetch(
            `${TMDB_BASE_URL}/discover/movie?with_watch_providers=8&watch_region=US&sort_by=popularity.desc&language=en-US&page=1`,
            {
                method: "GET",
                headers: {
                    'accept': 'application/json',
                    'Authorization': `Bearer ${TMDB_API_TOKEN}`
                }
            }
        );

        if (!response.ok) {
            throw new APIError(`HTTP Error: ${response.status}`);
        }

        const data = await response.json();
        
        const contentItems: ContentItem[] = data.results.slice(0, 10).map((item: any) => ({
            id: item.id,
            title: item.title || item.name || 'Unknown',
            overview: item.overview || 'No description available',
            poster_path: item.poster_path,
            release_date: item.release_date || item.first_air_date,
            vote_average: item.vote_average || 0,
            vote_count: item.vote_count || 0,
            genre_ids: item.genre_ids || [],
            media_type: item.title ? 'movie' : 'tv',
            first_air_date: item.first_air_date,
            name: item.name
        }));

        return contentItems;
    } catch (error) {
        throw new APIError('Failed to fetch Netflix top 10.');
    }
};

/**
 * Fetch new releases (movies and shows from last 30 days)
 * @returns Promise<ContentItem[]> - New releases
 */
export const getNewReleases = async (): Promise<ContentItem[]> => {
    try {
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        const dateStr = thirtyDaysAgo.toISOString().split('T')[0];
        
        const response = await fetch(
            `${TMDB_BASE_URL}/discover/movie?primary_release_date.gte=${dateStr}&sort_by=popularity.desc&language=en-US&page=1`,
            {
                method: "GET",
                headers: {
                    'accept': 'application/json',
                    'Authorization': `Bearer ${TMDB_API_TOKEN}`
                }
            }
        );

        if (!response.ok) {
            throw new APIError(`HTTP Error: ${response.status}`);
        }

        const data = await response.json();
        
        const contentItems: ContentItem[] = data.results.slice(0, 10).map((item: any) => ({
            id: item.id,
            title: item.title || item.name || 'Unknown',
            overview: item.overview || 'No description available',
            poster_path: item.poster_path,
            release_date: item.release_date || item.first_air_date,
            vote_average: item.vote_average || 0,
            vote_count: item.vote_count || 0,
            genre_ids: item.genre_ids || [],
            media_type: item.title ? 'movie' : 'tv',
            first_air_date: item.first_air_date,
            name: item.name
        }));

        return contentItems;
    } catch (error) {
        throw new APIError('Failed to fetch new releases.');
    }
};

/**
 * Fetch top K-Dramas (Korean TV shows)
 * @returns Promise<ContentItem[]> - Top K-Dramas
 */
export const getTopKDramas = async (): Promise<ContentItem[]> => {
    try {
        const response = await fetch(
            `${TMDB_BASE_URL}/discover/tv?with_original_language=ko&sort_by=popularity.desc&language=en-US&page=1`,
            {
                method: "GET",
                headers: {
                    'accept': 'application/json',
                    'Authorization': `Bearer ${TMDB_API_TOKEN}`
                }
            }
        );

        if (!response.ok) {
            throw new APIError(`HTTP Error: ${response.status}`);
        }

        const data = await response.json();
        
        const contentItems: ContentItem[] = data.results.slice(0, 10).map((item: any) => ({
            id: item.id,
            title: item.name || item.title || 'Unknown',
            overview: item.overview || 'No description available',
            poster_path: item.poster_path,
            release_date: item.first_air_date || item.release_date,
            vote_average: item.vote_average || 0,
            vote_count: item.vote_count || 0,
            genre_ids: item.genre_ids || [],
            media_type: 'tv',
            first_air_date: item.first_air_date,
            name: item.name
        }));

        return contentItems;
    } catch (error) {
        throw new APIError('Failed to fetch K-Dramas.');
    }
};

/**
 * Fetch popular TV series
 * @returns Promise<ContentItem[]> - Popular series
 */
export const getPopularSeries = async (): Promise<ContentItem[]> => {
    try {
        const response = await fetch(
            `${TMDB_BASE_URL}/tv/popular?language=en-US&page=1`,
            {
                method: "GET",
                headers: {
                    'accept': 'application/json',
                    'Authorization': `Bearer ${TMDB_API_TOKEN}`
                }
            }
        );

        if (!response.ok) {
            throw new APIError(`HTTP Error: ${response.status}`);
        }

        const data = await response.json();
        
        const contentItems: ContentItem[] = data.results.slice(0, 10).map((item: any) => ({
            id: item.id,
            title: item.name || item.title || 'Unknown',
            overview: item.overview || 'No description available',
            poster_path: item.poster_path,
            release_date: item.first_air_date || item.release_date,
            vote_average: item.vote_average || 0,
            vote_count: item.vote_count || 0,
            genre_ids: item.genre_ids || [],
            media_type: 'tv',
            first_air_date: item.first_air_date,
            name: item.name
        }));

        return contentItems;
    } catch (error) {
        throw new APIError('Failed to fetch popular series.');
    }
};

/**
 * Fetch popular movies
 * @returns Promise<ContentItem[]> - Popular movies
 */
export const getPopularMovies = async (): Promise<ContentItem[]> => {
    try {
        const response = await fetch(
            `${TMDB_BASE_URL}/movie/popular?language=en-US&page=1`,
            {
                method: "GET",
                headers: {
                    'accept': 'application/json',
                    'Authorization': `Bearer ${TMDB_API_TOKEN}`
                }
            }
        );

        if (!response.ok) {
            throw new APIError(`HTTP Error: ${response.status}`);
        }

        const data = await response.json();
        
        const contentItems: ContentItem[] = data.results.slice(0, 10).map((item: any) => ({
            id: item.id,
            title: item.title || item.name || 'Unknown',
            overview: item.overview || 'No description available',
            poster_path: item.poster_path,
            release_date: item.release_date || item.first_air_date,
            vote_average: item.vote_average || 0,
            vote_count: item.vote_count || 0,
            genre_ids: item.genre_ids || [],
            media_type: 'movie',
            first_air_date: item.first_air_date,
            name: item.name
        }));

        return contentItems;
    } catch (error) {
        throw new APIError('Failed to fetch popular movies.');
    }
};

/**
 * Fetch TV series details including seasons
 * @param seriesId - The TV series ID
 * @returns Promise with series details including seasons
 */
export interface SeasonInfo {
    id: number;
    name: string;
    overview: string;
    season_number: number;
    episode_count: number;
    air_date?: string;
    poster_path?: string;
}

export interface EpisodeInfo {
    id: number;
    name: string;
    episode_number: number;
    season_number: number;
    overview: string;
    still_path?: string;
    vote_average: number;
    air_date?: string;
    runtime?: number;
}

export interface TVSeriesDetails {
    id: number;
    name: string;
    overview: string;
    poster_path?: string;
    first_air_date?: string;
    vote_average: number;
    genres: { id: number; name: string }[];
    seasons: SeasonInfo[];
    number_of_seasons: number;
    number_of_episodes: number;
    episode_run_time: number[];
    status: string;
    type: string;
}

export const getTVSeriesDetails = async (seriesId: number): Promise<TVSeriesDetails> => {
    try {
        const response = await fetch(
            `${TMDB_BASE_URL}/tv/${seriesId}?language=en-US`,
            {
                method: "GET",
                headers: {
                    'accept': 'application/json',
                    'Authorization': `Bearer ${TMDB_API_TOKEN}`
                }
            }
        );

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new APIError(
                errorData.status_message || `HTTP Error: ${response.status}`,
                response.status
            );
        }

        const data = await response.json();
        
        return {
            id: data.id,
            name: data.name,
            overview: data.overview || 'No description available',
            poster_path: data.poster_path,
            first_air_date: data.first_air_date,
            vote_average: data.vote_average || 0,
            genres: data.genres || [],
            seasons: (data.seasons || []).map((season: any) => ({
                id: season.id,
                name: season.name,
                overview: season.overview || '',
                season_number: season.season_number,
                episode_count: season.episode_count,
                air_date: season.air_date,
                poster_path: season.poster_path,
            })).filter((season: SeasonInfo) => season.season_number > 0), // Filter out specials (season 0)
            number_of_seasons: data.number_of_seasons,
            number_of_episodes: data.number_of_episodes,
            episode_run_time: data.episode_run_time || [],
            status: data.status || 'Ended',
            type: data.type || 'Scripted',
        };
    } catch (error) {
        if (error instanceof APIError) {
            throw error;
        }
        
        if (error instanceof TypeError && error.message.includes('fetch')) {
            throw new APIError('Network error. Please check your internet connection.');
        }
        
        throw new APIError('Failed to fetch TV series details. Please try again later.');
    }
};

/**
 * Fetch episodes for a specific season of a TV series
 * @param seriesId - The TV series ID
 * @param seasonNumber - The season number
 * @returns Promise<EpisodeInfo[]> - Array of episodes
 */
export const getSeasonEpisodes = async (seriesId: number, seasonNumber: number): Promise<EpisodeInfo[]> => {
    try {
        const response = await fetch(
            `${TMDB_BASE_URL}/tv/${seriesId}/season/${seasonNumber}?language=en-US`,
            {
                method: "GET",
                headers: {
                    'accept': 'application/json',
                    'Authorization': `Bearer ${TMDB_API_TOKEN}`
                }
            }
        );

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new APIError(
                errorData.status_message || `HTTP Error: ${response.status}`,
                response.status
            );
        }

        const data = await response.json();
        
        return (data.episodes || []).map((episode: any) => ({
            id: episode.id,
            name: episode.name || `Episode ${episode.episode_number}`,
            episode_number: episode.episode_number,
            season_number: episode.season_number,
            overview: episode.overview || 'No description available',
            still_path: episode.still_path,
            vote_average: episode.vote_average || 0,
            air_date: episode.air_date,
            runtime: episode.runtime || (episode.episode_run_time && episode.episode_run_time[0]) || 0,
        }));
    } catch (error) {
        if (error instanceof APIError) {
            throw error;
        }
        
        if (error instanceof TypeError && error.message.includes('fetch')) {
            throw new APIError('Network error. Please check your internet connection.');
        }
        
        throw new APIError('Failed to fetch season episodes. Please try again later.');
    }
};

/**
 * Fetch top 10 content in India
 * @returns Promise<ContentItem[]> - Top 10 in India
 */
export const getTopInIndia = async (): Promise<ContentItem[]> => {
    try {
        const response = await fetch(
            `${TMDB_BASE_URL}/movie/popular?region=IN&language=en-US&page=1`,
            {
                method: "GET",
                headers: {
                    'accept': 'application/json',
                    'Authorization': `Bearer ${TMDB_API_TOKEN}`
                }
            }
        );

        if (!response.ok) {
            throw new APIError(`HTTP Error: ${response.status}`);
        }

        const data = await response.json();
        
        const contentItems: ContentItem[] = data.results.slice(0, 10).map((item: any) => ({
            id: item.id,
            title: item.title || item.name || 'Unknown',
            overview: item.overview || 'No description available',
            poster_path: item.poster_path,
            release_date: item.release_date || item.first_air_date,
            vote_average: item.vote_average || 0,
            vote_count: item.vote_count || 0,
            genre_ids: item.genre_ids || [],
            media_type: item.title ? 'movie' : 'tv',
            first_air_date: item.first_air_date,
            name: item.name
        }));

        return contentItems;
    } catch (error) {
        throw new APIError('Failed to fetch top content in India.');
    }
};
