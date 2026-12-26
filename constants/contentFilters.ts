/**
 * Centralized code-level content filtering configuration.
 *
 * Single source of truth for adult/NSFW filtering across the entire app
 * (All, K-Drama, Anime, Search, Recommendations, and ViewAll pagination):
 * - NSFW_FILTER -> set NSFW_FILTER_ENABLED to true
 * - NO_NSFW_FILTER -> set NSFW_FILTER_ENABLED to false
 */
export const CONTENT_FILTERS = {
  NSFW_FILTER_ENABLED: true,
} as const;
