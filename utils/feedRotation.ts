import { ContentItem } from '@/api/getProviders';

export interface ImpressionEntry {
  lastShownAt: number;
  count: number;
}

const DAY_MS = 1000 * 60 * 60 * 24;

export function contentKey(item: Pick<ContentItem, 'id' | 'media_type'>): string {
  return `${item.media_type}:${item.id}`;
}

/** Deterministic 32-bit FNV-1a hash for stable cross-session rotation without per-render randomness. */
export function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function buildRotationSeed(sessionNumber: number, refreshCounter = 0): number {
  return Math.max(1, sessionNumber) * 31 + Math.max(0, refreshCounter) * 97;
}

/** Picks a rotated TMDB page (1..maxPages) deterministically per session + section bucket. */
export function getRotatedPage(bucketKey: string, rotationSeed: number, maxPages = 4): number {
  if (maxPages <= 1) return 1;
  const offset = hashString(bucketKey) % maxPages;
  return ((Math.max(0, rotationSeed) + offset) % maxPages) + 1;
}

/**
 * Computes recency-weighted impression penalty.
 * Titles shown earlier gradually re-enter rotation after several days so small pools never exhaust.
 */
export function getImpressionPenalty(
  record: ImpressionEntry | undefined,
  referenceNowMs: number
): number {
  if (!record || record.lastShownAt <= 0) return 0;
  const ageMs = Math.max(0, referenceNowMs - record.lastShownAt);
  const ageDays = ageMs / DAY_MS;

  if (ageDays < 0.75) {
    return 22 + Math.min(record.count, 5) * 3;
  }
  if (ageDays < 3) {
    return 12 + Math.min(record.count, 5) * 2;
  }
  if (ageDays < 7) {
    return 4.5 + Math.min(record.count, 4) * 0.5;
  }
  // Older than a week: gradual reintroduction into discovery rotation
  return 0.5;
}

export function deduplicateItems(items: ContentItem[]): ContentItem[] {
  const seen = new Set<string>();
  const unique: ContentItem[] = [];
  for (const item of items) {
    const key = contentKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
  }
  return unique;
}

/**
 * Rotates and prioritizes unseen items deterministically using `rotationSeed`.
 * Never uses Math.random() so lists remain completely stable while scrolling.
 */
export function prioritizeAndRotateItems(
  items: ContentItem[],
  options: {
    rowKey: string;
    rotationSeed: number;
    shownSnapshot?: Record<string, ImpressionEntry>;
    referenceNowMs?: number;
    preserveRankOrder?: boolean;
    rotationStrength?: number;
  }
): ContentItem[] {
  const unique = deduplicateItems(items);
  if (unique.length <= 1 || options.preserveRankOrder) {
    return unique;
  }

  const snapshot = options.shownSnapshot ?? {};
  const nowMs = options.referenceNowMs ?? 0;
  const strength = options.rotationStrength ?? 6.5;
  const len = unique.length;

  return unique
    .map((item, idx) => {
      const key = contentKey(item);
      const rankScore = ((len - idx) / len) * 14;
      const impressionPenalty = getImpressionPenalty(snapshot[key], nowMs);
      const jitterUnit = (hashString(`${options.rotationSeed}:${options.rowKey}:${key}`) % 1000) / 1000;
      const score = rankScore - impressionPenalty + jitterUnit * strength;
      return { item, score };
    })
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item);
}

export interface DeduplicatableSection<T extends { key: string; data?: ContentItem[]; isLoading?: boolean }> {
  row: T;
  showNumbers?: boolean;
  minItems?: number;
  maxItems?: number;
  rotationStrength?: number;
  preserveRankOrder?: boolean;
  allowCrossRowDedup?: boolean;
}

/**
 * Walks feed sections top-to-bottom in a single deterministic pass:
 * 1. Deduplicates within each row.
 * 2. Rotates unseen titles to the front based on session impression snapshot.
 * 3. Avoids duplicating titles across sections in the same feed and strictly
 *    avoids back-to-back duplicates in adjacent sections whenever alternatives exist.
 */
export function allocateFeedSections<
  T extends { key: string; data?: ContentItem[]; isLoading?: boolean }
>(
  entries: DeduplicatableSection<T>[],
  options: {
    rotationSeed: number;
    shownSnapshot: Record<string, ImpressionEntry>;
    referenceNowMs: number;
    excludeKeys?: Set<string>;
  }
): T[] {
  const seenInFeed = new Set<string>();
  let prevRowKeys = new Set<string>();
  const output: T[] = [];

  for (const entry of entries) {
    const { row } = entry;
    const rawItems = row.data ?? [];

    if (row.isLoading && rawItems.length === 0) {
      output.push(row);
      prevRowKeys = new Set<string>();
      continue;
    }

    const rotated = prioritizeAndRotateItems(rawItems, {
      rowKey: row.key,
      rotationSeed: options.rotationSeed,
      shownSnapshot: options.shownSnapshot,
      referenceNowMs: options.referenceNowMs,
      preserveRankOrder: entry.preserveRankOrder ?? Boolean(entry.showNumbers),
      rotationStrength: entry.rotationStrength ?? 6.5,
    }).filter((item) => !options.excludeKeys?.has(contentKey(item)));

    const minItems = entry.minItems ?? (entry.showNumbers ? 10 : 8);
    const maxItems = entry.maxItems ?? (entry.showNumbers ? 10 : 15);

    let chosen: ContentItem[];
    if (entry.allowCrossRowDedup === false) {
      chosen = rotated.slice(0, maxItems);
    } else {
      const fresh: ContentItem[] = [];
      const nonAdjacentFallback: ContentItem[] = [];
      const lastResortAdjacent: ContentItem[] = [];

      for (const item of rotated) {
        const key = contentKey(item);
        if (!seenInFeed.has(key)) {
          fresh.push(item);
        } else if (!prevRowKeys.has(key)) {
          nonAdjacentFallback.push(item);
        } else {
          lastResortAdjacent.push(item);
        }
      }

      chosen = [...fresh];
      if (chosen.length < minItems) {
        const needed = minItems - chosen.length;
        chosen.push(...nonAdjacentFallback.slice(0, needed));
      }
      if (chosen.length < Math.min(4, minItems) && lastResortAdjacent.length > 0) {
        const needed = Math.min(4, minItems) - chosen.length;
        chosen.push(...lastResortAdjacent.slice(0, needed));
      }
      chosen = chosen.slice(0, maxItems);
    }

    const currentRowKeys = new Set<string>();
    for (const item of chosen) {
      const key = contentKey(item);
      seenInFeed.add(key);
      currentRowKeys.add(key);
    }
    prevRowKeys = currentRowKeys;

    output.push({
      ...row,
      data: chosen,
    });
  }

  return output;
}
