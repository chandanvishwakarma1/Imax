import { ContentItem, getImageUrl } from '@/api/getProviders';
import { useLibrary } from '@/hooks/useLibrary';
import { Image } from 'expo-image';
import { ChevronRight } from 'lucide-react-native';
import React, { useCallback, useEffect } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  POSTER_GAP,
  POSTER_HEIGHT,
  POSTER_WIDTH,
  PosterCard,
  TOP10_ITEM_WIDTH,
  TOP10_POSTER_HEIGHT,
  Top10Card,
} from './NetflixCard';

const SKELETON_COUNT = [0, 1, 2, 3, 4];

interface HorizontalSectionProps {
  title: string;
  data?: ContentItem[];
  isLoading: boolean;
  isError: boolean;
  onViewAll?: () => void;
  showNumbers?: boolean;
  showBrandBadges?: boolean;
  onContentPress: (item: ContentItem) => void;
}

export const HorizontalSection = React.memo(function HorizontalSection({
  title,
  data = [],
  isLoading,
  isError,
  onViewAll,
  showNumbers = false,
  showBrandBadges = false,
  onContentPress,
}: HorizontalSectionProps) {
  const { isInMyList, toggleMyList } = useLibrary();
  const itemStride = (showNumbers ? TOP10_ITEM_WIDTH : POSTER_WIDTH) + POSTER_GAP;

  useEffect(() => {
    if (!data || data.length === 0) return;
    const urls = data
      .slice(0, 5)
      .map((item) => getImageUrl(item.thumb_path || item.poster_path, 'w185'))
      .filter((u): u is string => Boolean(u));
    if (urls.length > 0) {
      Image.prefetch(urls, 'memory-disk').catch(() => {});
    }
  }, [data]);

  const getItemLayout = useCallback(
    (_: ArrayLike<ContentItem> | null | undefined, index: number) => ({
      length: itemStride,
      offset: itemStride * index,
      index,
    }),
    [itemStride]
  );

  const renderItem = useCallback(
    ({ item, index }: { item: ContentItem; index: number }) => {
      const inMyList = isInMyList(item.id, item.media_type);
      return showNumbers ? (
        <Top10Card
          item={item}
          rank={index + 1}
          onPress={onContentPress}
          inMyList={inMyList}
          onToggleMyList={toggleMyList}
        />
      ) : (
        <PosterCard
          item={item}
          onPress={onContentPress}
          showBrandBadge={showBrandBadges && index % 3 === 0}
          inMyList={inMyList}
          onToggleMyList={toggleMyList}
        />
      );
    },
    [showNumbers, showBrandBadges, onContentPress, isInMyList, toggleMyList]
  );

  const keyExtractor = useCallback(
    (item: ContentItem) => `${title}-${item.media_type}-${item.id}`,
    [title]
  );

  if (isError) return null;
  if (!isLoading && data.length === 0) return null;

  return (
    <View style={styles.section}>
      <Pressable onPress={onViewAll} disabled={!onViewAll} style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {onViewAll ? <ChevronRight size={18} color="#B3B3B3" /> : null}
      </Pressable>

      {isLoading ? (
        <View style={styles.skeletonRow}>
          {SKELETON_COUNT.map((idx) => (
            <View
              key={idx}
              style={[
                styles.skeletonCard,
                showNumbers && { width: TOP10_ITEM_WIDTH, height: TOP10_POSTER_HEIGHT },
              ]}
            />
          ))}
        </View>
      ) : (
        <FlatList
          horizontal
          data={data}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          getItemLayout={getItemLayout}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.horizontalList}
          ItemSeparatorComponent={ListSeparator}
          initialNumToRender={4}
          maxToRenderPerBatch={4}
          windowSize={5}
          removeClippedSubviews
        />
      )}
    </View>
  );
});

const ListSeparator = () => <View style={{ width: POSTER_GAP }} />;

const styles = StyleSheet.create({
  section: {
    marginBottom: 24,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.2,
  },
  horizontalList: {
    paddingHorizontal: 14,
  },
  skeletonRow: {
    flexDirection: 'row',
    paddingHorizontal: 14,
    gap: POSTER_GAP,
  },
  skeletonCard: {
    width: POSTER_WIDTH,
    height: POSTER_HEIGHT,
    borderRadius: 18,
    backgroundColor: '#191919',
  },
});
