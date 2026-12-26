# IMAX Hybrid Discovery & Personalized Recommendation Engine

> **Architecture & Signal Specification**  
> Combines a centralized code-level content filter ([`constants/contentFilters.ts`](constants/contentFilters.ts) & [`utils/contentFilter.ts`](utils/contentFilter.ts)), on-device behavioral taste profiling and impression memory ([`hooks/useLibrary.tsx`](hooks/useLibrary.tsx)), multi-source TMDB candidate retrieval with cold-start diversity ([`api/getProviders.ts`](api/getProviders.ts)), cross-session rotation and cross-section deduplication ([`utils/feedRotation.ts`](utils/feedRotation.ts)), and infinite-scroll grid pagination ([`app/(index)/ViewAll.tsx`](app/%28index%29/ViewAll.tsx)).

It powers discovery and personalized rows across three tabs:

| Scope | Description | Screen |
| :--- | :--- | :--- |
| `all` | Global All Discovery Feed | [`app/(tabs)/index.tsx`](app/%28tabs%29/index.tsx) |
| `kdrama` | Korean Drama & Film Feed (`original_language = "ko"`) | [`app/(tabs)/kdrama.tsx`](app/%28tabs%29/kdrama.tsx) |
| `anime` | Safe Japanese Animation Feed (`ja` + genre `16`) | [`app/(tabs)/anime.tsx`](app/%28tabs%29/anime.tsx) |

---

## Pipeline Overview

```mermaid
flowchart LR
    S0["Stage 0: Centralized NSFW Filter<br/>(NSFW_FILTER_ENABLED)"] --> S1["Stage 1: On-Device Signals & Impressions<br/>(Likes, Binge Depth, Downloads, Dismissals, shownHistory)"]
    S1 --> S2["Stage 2: TasteProfile & Scoped Signals<br/>(Global, K-Drama, Anime)"]
    S2 --> S3["Stage 3: Multi-Source TMDB Retrieval<br/>(Rotated Pages + Cold-Start Fallback)"]
    S3 --> S4["Stage 4: Hybrid Scoring & MMR Rerank<br/>(Impression Decay + Consensus Boost)"]
    S4 --> S5["Stage 5: Rotation, Cross-Row Dedup & Infinite Pagination<br/>(allocateFeedSections + ViewAll)"]
```

---

## Stage 0: Centralized Code-Level NSFW Filter

**Single source of truth:** [`constants/contentFilters.ts`](constants/contentFilters.ts)

```ts
export const CONTENT_FILTERS = {
  NSFW_FILTER_ENABLED: true,
} as const;
```

- `NSFW_FILTER` sets `NSFW_FILTER_ENABLED` to `true`.
- `NO_NSFW_FILTER` sets `NSFW_FILTER_ENABLED` to `false`.
- There is **no** in-app toggle or user setting. All filtering routes through [`utils/contentFilter.ts`](utils/contentFilter.ts):
  - `getTmdbIncludeAdultParam()` switches TMDB queries between `include_adult=false` and `include_adult=true`.
  - `isAllowedFeedItem()` validates `poster_path` and checks `isAdultOrNsfwMetadata()` (`adult === true` plus explicit keyword matching when enabled).
  - `isKoreanContentMetadata()` enforces Korean origin (`ko` / `KR`) plus safety rules.
  - `isValidAnimeMetadata()` enforces Japanese animation (`ja` + genre `16`), excludes News/Reality/Talk (`10763`, `10764`, `10767`), and applies safety rules without dropping obscure/low-vote OVAs.
  - [`hooks/useProviders.ts`](hooks/useProviders.ts) scopes React Query keys with `'sfw'` vs `'all'` so cache isolation matches configuration state.
  - [`components/NsfwFilterBadge.tsx`](components/NsfwFilterBadge.tsx) renders an `NSFW Filter: Off` badge in the top filter row across **All**, **K-Drama**, **Anime**, and **Search** only when `NSFW_FILTER_ENABLED` is `false` (returns `null` when enabled).

> [!NOTE]
> TMDB's crowd-sourced `adult` flag and keyword checks depend on upstream metadata and cannot guarantee complete detection of every mature title if TMDB omits tags.

---

## Stage 1: User Signals & Impression Memory

Persisted in `AsyncStorage` under key `@imax_netflix_library_v1` in [`hooks/useLibrary.tsx`](hooks/useLibrary.tsx).

### A. Positive & Engagement Signals

| # | Signal | Storage Field(s) | Base Weight Formula | Recency Decay | Excluded from Output? |
| :-: | :--- | :--- | :--- | :--- | :---: |
| 1 | **Explicit Likes** | `likedItems`, `likedTimestamps` | `4.2` | `1 / (1 + ageDays * 0.14)` | Yes |
| 2 | **Continue Watching + Binge Depth** | `continueWatching` | `(2.8 + progress * 1.6) * bingeMultiplier` | `1 / (1 + ageDays * 0.14)` | Yes |
| 3 | **Offline Downloads** | `downloads` | `2.75` | `1 / (1 + ageDays * 0.14)` | Yes |
| 4 | **My List Bookmarks** | `myList`, `myListTimestamps` | `2.1` | `1 / (1 + ageDays * 0.14)` | Yes |
| 5 | **Content Detail Views** | `viewedItems` | `1.0 + min(viewCount, 5) * 0.35` | `1 / (1 + ageDays * 0.14)` | No (`viewedKeys`, `-9.0` penalty) |
| 6 | **Category / Filter Browse Intent** | `categoryClicks` | `0.75 * min(clickCount, 6)` | `1 / (1 + ageDays * 0.20)` | N/A (feeds genre affinity) |
| 7 | **Recent Search Intent** | `recentSearches` | Top `2` queries passed to Stage 3 | Ordered most-recent first | N/A |

- **Binge Depth Multiplier** (for `continueWatching`):
  ```text
  bingeMultiplier = 1 + min(0.50, max(0, season - 1) * 0.16 + min(10, max(0, episode - 1)) * 0.035)
  ```

### B. Negative / Dismissal Signals

| # | Signal | Storage Field | Weight & Decay | Behavior |
| :-: | :--- | :--- | :--- | :--- |
| 8 | **Dismissed & Unliked Titles** | `dismissedItems` | `2.0 * (1 / (1 + ageDays * 0.05))` | Triggered when removing from Continue Watching or unliking; cleared automatically if re-liked, watched, or saved to My List. |

- **Negative Genre Penalty (`dislikedGenreWeights`):** Top `2` favorite genres are protected from penalties, and negative weights only activate when `negativeGenreWeight >= 0.65 * positiveGenreWeight`.

### C. Cross-Session Impression Memory

- `shownHistory` stores up to `350` recently displayed items (`{ lastShownAt, count }`) written via a `1500ms` debounced batch after feed render.
- On launch, `sessionShownSnapshot` and `sessionReferenceNowMs` are **frozen for the session** so rows never reshuffle while scrolling.
- `sessionCount` persists across launches, and pull-to-refresh invokes `bumpRotationSession()` to advance `rotationSeed`:
  ```text
  rotationSeed = max(1, sessionCount) * 31 + max(0, refreshCounter) * 97
  ```

---

## Stage 2: Derived Taste Profile (`TasteProfile` & `ScopedTasteSignals`)

Computed via `computeScopedSignals` in [`hooks/useLibrary.tsx`](hooks/useLibrary.tsx):

- **`anchorItems`** (`anchorItems`, `kdramaAnchorItems`, `animeAnchorItems`): Top `3` highest-scoring seed titles.
- **`favoriteGenres`**: Top `6` weighted TMDB genre IDs.
- **`genreWeights`**: Top `8` genres normalized to `0.000..1.000`.
- **`topGenrePairs`**: Top `2` co-occurring genre pairs `[gidA, gidB]`.
- **`dislikedGenreWeights`**: Normalized `0.000..1.000` negative genre weights.
- **`preferredLanguages`**: Top `3` `original_language` codes by weighted frequency.
- **`tvRatio`**: Weighted `TV / (TV + Movie)` preference ratio (`0.0..1.0`).
- **`preferredEraYear` & `preferredMinYear`**: Weighted mean release year and soft era floor.
- **`avgPreferredVote` & `avgPreferredPopularity`**: Weighted quality and popularity baselines.
- **Domain Scoping:** K-Drama uses `kdramaSignals` when `>= 2` Korean signals exist; Anime uses `animeSignals` when `>= 2` Anime signals exist (each falls back to global taste).

---

## Stage 3: Multi-Source Candidate Retrieval & Cold-Start Fallback

Executed in parallel via `Promise.allSettled` inside `getPersonalizedRecommendations` ([`api/getProviders.ts`](api/getProviders.ts)) using session-rotated discovery pages (`discoveryPage` in `1..3`, `gemPage` in `1..4`):

| # | Retrieval Source | TMDB Endpoint / Filter | Source Weight(s) |
| :-: | :--- | :--- | :--- |
| 1 | **Collaborative Filtering** | `/${mediaType}/${id}/recommendations` for top `3` anchors | `1.65`, `1.35`, `1.15` |
| 2 | **Content-Based Similarity** | `/${mediaType}/${id}/similar` for top `2` anchors | `1.25`, `1.00` |
| 3 | **Genre + Era + Quality Discovery** | `/discover/movie` & `/discover/tv` across rotated `discoveryPage` with scope safety/language filters | `1.30` / `1.05` (scoped), `1.10..1.35` (global) |
| 4 | **Genre-Pair Synergy Discovery** | `/discover/${media}` with comma `AND` filter on `topGenrePairs[0]` | `1.20` |
| 5 | **Language Affinity Discovery** | Top `2` non-English `preferredLanguages` (global `all` scope) | `1.20` / `0.95` (TV), `1.10` / `0.85` (Movie) |
| 6 | **Hidden-Gem Discovery** | `getHiddenGems(mediaFilter, gemPage)` when `avgPreferredVote >= 7.3` | `1.05` |
| 7 | **Search Intent Retrieval** | Top `2` `recentSearchQueries` via `searchContent` | `1.15`, `0.85` |
| 8 | **Cold-Start Enrichment** | Activated when `anchorItems.length === 0`: daily trending, rotated popular movies/TV, `getDiscoverSomethingNew`, `getTrendingKDramas`, `getTrendingAnime` & `getAnimeClassicEra` | `1.00..1.25` |

---

## Stage 4: Hybrid Scoring & MMR-Lite Diversity Reranking

Candidates pass centralized safety, scope (`ko` / safe `ja` animation), media-type, and `excludeKeys` filters, then receive:

| # | Factor | Formula |
| :-: | :--- | :--- |
| 1 | **Source Rank Score** | `sourceWeight * max(2, 22 - rank * 0.65)` |
| 2 | **Continuous Genre Bonus** | `min(12.5, sum(genreWeights[gid] * 5.2))` |
| 3 | **Genre-Pair Synergy Bonus** | `+3.5` per matching `[gA, gB]` in `topGenrePairs` |
| 4 | **Negative Genre Penalty** | `-min(7.5, sum(dislikedGenreWeights[gid] * 3.8))` |
| 5 | **Language Affinity Bonus** | `+4.2` (1st lang), `+2.2` (2nd lang), `+1.0` (3rd lang) |
| 6 | **Format Alignment** | `(tvRatio - 0.5) * 4.5` (TV) or `(0.5 - tvRatio) * 4.5` (Movie) |
| 7 | **Gaussian Era Match** | `2.8 * exp(-((relYear - preferredEraYear)^2) / 128)` |
| 8 | **Freshness Bonus** | `+1.3` if released within the last `2` years |
| 9 | **Bayesian Quality Score** | `((v / (v + 50)) * R + (50 / (v + 50)) * 6.5) * 0.9` |
| 10 | **Popularity Calibration** | `min(2.6, log10(pop + 1) * 0.75) + max(0, 1.2 - |logPop - avgPreferredPopularity| * 0.45)` |
| 11 | **Viewed Fatigue Penalty** | `-9.0` if key is in `viewedKeys` |
| 12 | **Impression Freshness Penalty** | `-getImpressionPenalty(shownHistory[key], referenceNowMs) * 0.45` |
| 13 | **Deterministic Session Tie** | `((hashString(rotationSeed:scope:key) % 1000) / 1000) * 2.4` |

- **Multi-Source Consensus Boost:** `score += newItemScore * 0.55 + 4.5`
- **MMR-Lite Diversity Rerank:** Picks top `20` from top `45` using `adjustedScore = rawScore - (clusterCount * 2.2)` per `(media_type, original_language, primary_genre)` cluster.

---

## Stage 5: Rotation, Deduplication & Infinite Pagination

1. **Deterministic Page Rotation (`getRotatedPage`):** Uses 32-bit FNV-1a `hashString(bucketKey)` plus `rotationSeed` so discovery queries rotate across TMDB pages (`1..maxPages`) between sessions without `Math.random()` flicker during renders.
2. **Impression Decay & Reintroduction (`getImpressionPenalty`):**
   - `< 0.75` days: `22 + min(count, 5) * 3`
   - `< 3` days: `12 + min(count, 5) * 2`
   - `< 7` days: `4.5 + min(count, 4) * 0.5`
   - `>= 7` days: `0.5` (gradual reintroduction so smaller catalogs never exhaust)
3. **Cross-Section & Adjacent-Row Deduplication (`allocateFeedSections`):** Walks feed sections top-to-bottom, preserves ranked order on numbered Top-10 rows, avoids repeating titles across rows, strictly avoids adjacent-row overlaps whenever alternatives exist, and forwards `aboveKeys` to lazy below-the-fold rows.
4. **Infinite Grid Pagination:** [`app/(index)/ViewAll.tsx`](app/%28index%29/ViewAll.tsx) uses `useInfiniteSectionContent` (`useInfiniteQuery`) backed by `getSectionPage` (`1..8` pages) and `deduplicateItems`.

---

## Key Files

| File | Responsibility |
| :--- | :--- |
| [`constants/contentFilters.ts`](constants/contentFilters.ts) | Single-boolean code-level NSFW filter config (`NSFW_FILTER_ENABLED`) |
| [`utils/contentFilter.ts`](utils/contentFilter.ts) | Centralized NSFW, K-Drama, and Anime metadata validation guards |
| [`utils/feedRotation.ts`](utils/feedRotation.ts) | Deterministic hash rotation, impression decay, deduplication, and `allocateFeedSections` |
| [`components/NsfwFilterBadge.tsx`](components/NsfwFilterBadge.tsx) | Non-interactive top-bar badge rendered only when `NSFW_FILTER_ENABLED` is `false` |
| [`hooks/useLibrary.tsx`](hooks/useLibrary.tsx) | Signal persistence, `shownHistory`, `sessionCount`, `rotationSeed`, and scoped profiles |
| [`api/getProviders.ts`](api/getProviders.ts) | Multi-source TMDB endpoints, `getSectionPage`, hybrid scoring, and MMR reranking |
| [`hooks/useProviders.ts`](hooks/useProviders.ts) | NSFW-scoped React Query keys, discovery hooks, and `useInfiniteSectionContent` |
| [`app/(tabs)/index.tsx`](app/%28tabs%29/index.tsx) | **All** discovery tab (Trending Today, Popular This Week, Hidden Gems, Discover New, personalized rows) |
| [`app/(tabs)/kdrama.tsx`](app/%28tabs%29/kdrama.tsx) | **K-Drama** discovery tab (scoped Korean dramas/films, Hidden Gems from Korea, Highly Rated) |
| [`app/(tabs)/anime.tsx`](app/%28tabs%29/anime.tsx) | **Anime** discovery tab (scoped anime TV/films, Hidden Anime Gems, Top Rated, Classic Essentials) |
| [`app/(tabs)/search.tsx`](app/%28tabs%29/search.tsx) | Search browse filter pills with `NsfwFilterBadge` |
| [`app/(index)/ViewAll.tsx`](app/%28index%29/ViewAll.tsx) | Infinite-scroll paginated section view with deduplication |
| [`scripts/verify-recommendations.mjs`](scripts/verify-recommendations.mjs) | Automated verification checks for filters, rotation, and deduplication |
