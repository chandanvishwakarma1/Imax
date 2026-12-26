import { ContentItem } from '@/api/getProviders';
import { HorizontalSection } from '@/components/HorizontalSection';
import { NsfwTabScope } from '@/constants/nsfwCatalog';
import { useNsfwCategoryContent } from '@/hooks/useProviders';
import {
  contentKey,
  getRotatedPage,
  ImpressionEntry,
  prioritizeAndRotateItems,
} from '@/utils/feedRotation';
import React, { useEffect, useMemo } from 'react';

interface LazyNsfwRowProps {
  title: string;
  categoryId: string;
  scope: NsfwTabScope;
  rotationSeed: number;
  shownSnapshot: Record<string, ImpressionEntry>;
  referenceNowMs: number;
  aboveKeys: Set<string>;
  onItemsDisplayed: (items: ContentItem[]) => void;
  onContentPress: (item: ContentItem) => void;
  onViewAll: () => void;
}

/**
 * Lazily fetches below-the-fold NSFW catalog rows as the user scrolls,
 * rotating titles daily and deduplicating against top-of-feed core rows.
 */
export const LazyNsfwRow = React.memo(function LazyNsfwRow({
  title,
  categoryId,
  scope,
  rotationSeed,
  shownSnapshot,
  referenceNowMs,
  aboveKeys,
  onItemsDisplayed,
  onContentPress,
  onViewAll,
}: LazyNsfwRowProps) {
  const dayIndex = Math.floor(Date.now() / (1000 * 60 * 60 * 24));
  const page = getRotatedPage(`nsfw-${scope}-${categoryId}`, rotationSeed + dayIndex, 3);
  const { data = [], isLoading, isError } = useNsfwCategoryContent(categoryId, scope, page, true);

  const displayData = useMemo(() => {
    const rotated = prioritizeAndRotateItems(data, {
      rowKey: `nsfw-${scope}-${categoryId}`,
      rotationSeed: rotationSeed + dayIndex,
      shownSnapshot,
      referenceNowMs,
    });
    const unseen = rotated.filter((item) => !aboveKeys.has(contentKey(item)));
    return (unseen.length >= 6 ? unseen : rotated).slice(0, 14);
  }, [data, scope, categoryId, rotationSeed, dayIndex, shownSnapshot, referenceNowMs, aboveKeys]);

  useEffect(() => {
    if (displayData.length > 0) onItemsDisplayed(displayData);
  }, [displayData, onItemsDisplayed]);

  return (
    <HorizontalSection
      title={title}
      data={displayData}
      isLoading={isLoading}
      isError={isError}
      onViewAll={onViewAll}
      onContentPress={onContentPress}
    />
  );
});
