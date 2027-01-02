import { ContentItem, getImageUrl } from '@/api/getProviders';
import { GENRES } from '@/constants/Genres';
import { useProviderContent } from '@/hooks/useProviders';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Calendar, Film, Filter, Search, Star, Tv } from 'lucide-react-native';
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type MediaType = 'all' | 'movie' | 'tv';
type SortOption = 'newest' | 'oldest' | 'highest_rated';
type YearRange = 'all' | '2020s' | '2010s' | '2000s' | '1990s' | 'older';

const useFilters = (content: ContentItem[]) => {
  const [mediaType, setMediaType] = useState<MediaType>('all');
  const [sortOption, setSortOption] = useState<SortOption>('newest');
  const [yearRange, setYearRange] = useState<YearRange>('all');
  const [selectedGenres, setSelectedGenres] = useState<number[]>([]);
  const [isFilterModalVisible, setIsFilterModalVisible] = useState(false);

  const filteredContent = useMemo(() => {
    let filtered = [...content];

    if (mediaType !== 'all') {
      filtered = filtered.filter((item) => item.media_type === mediaType);
    }

    if (yearRange !== 'all') {
      filtered = filtered.filter((item) => {
        const date = item.media_type === 'movie' ? item.release_date : item.first_air_date;
        if (!date) return true;
        const year = parseInt(date.split('-')[0], 10);
        switch (yearRange) {
          case '2020s':
            return year >= 2020;
          case '2010s':
            return year >= 2010 && year < 2020;
          case '2000s':
            return year >= 2000 && year < 2010;
          case '1990s':
            return year >= 1990 && year < 2000;
          case 'older':
            return year < 1990;
          default:
            return true;
        }
      });
    }

    if (selectedGenres.length > 0) {
      filtered = filtered.filter((item) =>
        selectedGenres.some((genreId) => item.genre_ids.includes(genreId))
      );
    }

    filtered.sort((a, b) => {
      const dateA = a.media_type === 'movie' ? a.release_date : a.first_air_date;
      const dateB = b.media_type === 'movie' ? b.release_date : b.first_air_date;
      switch (sortOption) {
        case 'newest':
          if (!dateA) return 1;
          if (!dateB) return -1;
          return new Date(dateB).getTime() - new Date(dateA).getTime();
        case 'oldest':
          if (!dateA) return 1;
          if (!dateB) return -1;
          return new Date(dateA).getTime() - new Date(dateB).getTime();
        case 'highest_rated':
          return b.vote_average - a.vote_average;
        default:
          return 0;
      }
    });

    return filtered;
  }, [content, mediaType, sortOption, yearRange, selectedGenres]);

  const resetFilters = useCallback(() => {
    setMediaType('all');
    setSortOption('newest');
    setYearRange('all');
    setSelectedGenres([]);
  }, []);

  return {
    mediaType,
    setMediaType,
    sortOption,
    setSortOption,
    yearRange,
    setYearRange,
    selectedGenres,
    setSelectedGenres,
    filteredContent,
    isFilterModalVisible,
    setIsFilterModalVisible,
    resetFilters,
  };
};

const ContentCard = React.memo(function ContentCard({
  item,
  onPress,
}: {
  item: ContentItem;
  onPress: (item: ContentItem) => void;
}) {
  const posterUri = getImageUrl(item.poster_path, 'w342');
  const title = item.media_type === 'movie' ? item.title : item.name || item.title;
  const date = item.media_type === 'movie' ? item.release_date : item.first_air_date;

  return (
    <Pressable
      style={({ pressed }) => [styles.contentItem, pressed && { opacity: 0.8 }]}
      onPress={() => onPress(item)}
    >
      {posterUri ? (
        <Image
          source={{ uri: posterUri }}
          style={styles.posterImage}
          contentFit="cover"
          cachePolicy="memory-disk"
        />
      ) : (
        <View style={styles.posterImage} />
      )}
      <View style={styles.contentCol}>
        <View>
          <Text style={styles.title} numberOfLines={2}>
            {title}
          </Text>
          <Text style={styles.overview} numberOfLines={3}>
            {item.overview}
          </Text>
        </View>
        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <Star size={14} color="#FBBF24" fill="#FBBF24" />
            <Text style={styles.metaText}>{item.vote_average.toFixed(1)}</Text>
          </View>
          <View style={styles.metaItem}>
            <Calendar size={14} color="#9CA3AF" />
            <Text style={styles.metaText}>{date?.split('-')[0] || 'N/A'}</Text>
          </View>
        </View>
      </View>
    </Pressable>
  );
});

export default function ProviderDetail() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { provider, providerId } = useLocalSearchParams();

  const parsedProvider = provider ? JSON.parse(provider as string) : null;
  const providerIdNumber = providerId ? parseInt(providerId as string, 10) : 0;

  const {
    data,
    isLoading,
    isError,
    error,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    refetch,
  } = useProviderContent(providerIdNumber);

  const content = useMemo(() => {
    return data?.pages.flatMap((page) => page.items) || [];
  }, [data]);

  const filters = useFilters(content);

  const handleOpenDetail = useCallback(
    (item: ContentItem) => {
      router.push({
        pathname: '/ContentDetail',
        params: { content: JSON.stringify(item) },
      });
    },
    [router]
  );

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#84CC16" />
      </View>
    );
  }

  if (isError) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>
          {error instanceof Error ? error.message : 'Failed to load content'}
        </Text>
        <Pressable onPress={() => refetch()} style={styles.retryBtn}>
          <Text style={styles.retryText}>Try Again</Text>
        </Pressable>
      </View>
    );
  }

  if (!parsedProvider || !providerIdNumber) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>Invalid provider data</Text>
        <Pressable onPress={() => router.back()} style={styles.retryBtn}>
          <Text style={styles.retryText}>Go Back</Text>
        </Pressable>
      </View>
    );
  }

  const toggleGenre = (genreId: number) => {
    filters.setSelectedGenres((prev) =>
      prev.includes(genreId) ? prev.filter((id) => id !== genreId) : [...prev, genreId]
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top + 8 }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <ArrowLeft size={24} color="#FFFFFF" />
        </Pressable>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {parsedProvider.provider_name}
          </Text>
          <Text style={styles.headerSub}>{filters.filteredContent.length} titles</Text>
        </View>
        <Pressable onPress={() => router.push('/(tabs)/search')} style={styles.headerIcon}>
          <Search size={21} color="#FFFFFF" />
        </Pressable>
        <Pressable
          onPress={() => filters.setIsFilterModalVisible(true)}
          style={styles.filterBtn}
        >
          <Filter size={16} color="#FFFFFF" />
          <Text style={styles.filterBtnText}>Filters</Text>
        </Pressable>
      </View>

      <FlatList
        data={filters.filteredContent}
        renderItem={({ item }) => <ContentCard item={item} onPress={handleOpenDetail} />}
        keyExtractor={(item) => `content-${item.media_type}-${item.id}`}
        contentContainerStyle={[styles.listContainer, { paddingBottom: insets.bottom + 24 }]}
        showsVerticalScrollIndicator={false}
        onEndReached={() => {
          if (hasNextPage && !isFetchingNextPage) {
            fetchNextPage();
          }
        }}
        onEndReachedThreshold={0.5}
        ListFooterComponent={
          isFetchingNextPage ? (
            <View style={styles.footerLoader}>
              <ActivityIndicator size="small" color="#84CC16" />
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>No content found with current filters.</Text>
            <Pressable onPress={filters.resetFilters} style={styles.retryBtn}>
              <Text style={styles.retryText}>Reset Filters</Text>
            </Pressable>
          </View>
        }
      />

      <Modal
        visible={filters.isFilterModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => filters.setIsFilterModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, { paddingBottom: insets.bottom + 20 }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Filters</Text>
              <Pressable onPress={() => filters.setIsFilterModalVisible(false)}>
                <Text style={styles.modalDone}>Done</Text>
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={styles.filterLabel}>Content Type</Text>
              <View style={styles.chipRow}>
                {[
                  { key: 'all' as MediaType, label: 'All', Icon: Filter },
                  { key: 'movie' as MediaType, label: 'Movies', Icon: Film },
                  { key: 'tv' as MediaType, label: 'TV Shows', Icon: Tv },
                ].map(({ key, label, Icon }) => {
                  const active = filters.mediaType === key;
                  return (
                    <Pressable
                      key={key}
                      onPress={() => filters.setMediaType(key)}
                      style={[styles.chip, active && styles.chipActive]}
                    >
                      <Icon size={15} color={active ? '#000000' : '#D4D4D4'} />
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={styles.filterLabel}>Sort By</Text>
              <View style={styles.chipRow}>
                {[
                  { key: 'newest' as SortOption, label: 'Newest' },
                  { key: 'oldest' as SortOption, label: 'Oldest' },
                  { key: 'highest_rated' as SortOption, label: 'Top Rated' },
                ].map((opt) => {
                  const active = filters.sortOption === opt.key;
                  return (
                    <Pressable
                      key={opt.key}
                      onPress={() => filters.setSortOption(opt.key)}
                      style={[styles.chip, active && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={styles.filterLabel}>Genres</Text>
              <View style={styles.chipRow}>
                {GENRES.filter((g) => !g.isSports).map((genre) => {
                  const active = filters.selectedGenres.includes(genre.id);
                  return (
                    <Pressable
                      key={genre.id}
                      onPress={() => toggleGenre(genre.id)}
                      style={[styles.chip, active && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {genre.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Pressable onPress={filters.resetFilters} style={styles.resetBtn}>
                <Text style={styles.resetBtnText}>Reset Filters</Text>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  center: {
    flex: 1,
    backgroundColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingBottom: 12,
    gap: 10,
  },
  headerCenter: {
    flex: 1,
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  headerSub: {
    color: '#8C8C8C',
    fontSize: 12,
  },
  headerIcon: {
    padding: 4,
  },
  filterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#262626',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    gap: 6,
  },
  filterBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  listContainer: {
    paddingHorizontal: 14,
    paddingTop: 6,
  },
  contentItem: {
    flexDirection: 'row',
    backgroundColor: '#141414',
    borderRadius: 18,
    padding: 10,
    marginBottom: 10,
    gap: 12,
  },
  posterImage: {
    width: 84,
    height: 126,
    borderRadius: 12,
    backgroundColor: '#1C1C1C',
  },
  contentCol: {
    flex: 1,
    justifyContent: 'space-between',
  },
  title: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 4,
  },
  overview: {
    color: '#A3A3A3',
    fontSize: 12.5,
    lineHeight: 17,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaText: {
    color: '#D4D4D4',
    fontSize: 12,
    fontWeight: '500',
  },
  footerLoader: {
    paddingVertical: 16,
    alignItems: 'center',
  },
  emptyBox: {
    paddingVertical: 40,
    alignItems: 'center',
    gap: 14,
  },
  emptyText: {
    color: '#8C8C8C',
    fontSize: 14,
  },
  errorText: {
    color: '#84CC16',
    fontSize: 15,
    textAlign: 'center',
    marginBottom: 14,
  },
  retryBtn: {
    backgroundColor: '#65A30D',
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: 4,
  },
  retryText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#161616',
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    padding: 18,
    maxHeight: '78%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  modalDone: {
    color: '#84CC16',
    fontSize: 15,
    fontWeight: '700',
  },
  filterLabel: {
    color: '#A3A3A3',
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 8,
    marginTop: 8,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#262626',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    gap: 6,
  },
  chipActive: {
    backgroundColor: '#FFFFFF',
  },
  chipText: {
    color: '#D4D4D4',
    fontSize: 13,
    fontWeight: '600',
  },
  chipTextActive: {
    color: '#000000',
  },
  resetBtn: {
    marginTop: 14,
    backgroundColor: '#262626',
    borderRadius: 4,
    paddingVertical: 12,
    alignItems: 'center',
  },
  resetBtnText: {
    color: '#84CC16',
    fontWeight: '700',
  },
});
