import { ContentItem, getImageUrl } from '@/api/getProviders';
import { useLibrary } from '@/hooks/useLibrary';
import {
  useNetflixTop10,
  useNewReleases,
  usePopularMovies,
  usePopularSeries,
  useTopInIndia,
  useTopKDramas,
} from '@/hooks/useProviders';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Check, Plus } from 'lucide-react-native';
import React, { useMemo } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const { width } = Dimensions.get('window');
const GRID_GAP = 8;
const GRID_PADDING = 14;
const POSTER_WIDTH = Math.floor((width - GRID_PADDING * 2 - GRID_GAP * 2) / 3);
const POSTER_HEIGHT = Math.round(POSTER_WIDTH * 1.5);

const ContentCard = React.memo(function ContentCard({
  item,
  inMyList,
  onToggleMyList,
  onPress,
}: {
  item: ContentItem;
  inMyList: boolean;
  onToggleMyList: (item: ContentItem) => void;
  onPress: () => void;
}) {
  const posterUri = getImageUrl(item.poster_path, 'w342');
  const title = item.media_type === 'movie' ? item.title : item.name || item.title;

  return (
    <View style={styles.card}>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [styles.fullBox, pressed && { opacity: 0.8 }]}
      >
        {posterUri ? (
          <Image
            source={{ uri: posterUri }}
            style={styles.poster}
            contentFit="cover"
            transition={120}
            cachePolicy="memory-disk"
          />
        ) : (
          <View style={[styles.poster, styles.posterFallback]}>
            <Text style={styles.fallbackTitle} numberOfLines={3}>
              {title}
            </Text>
          </View>
        )}
      </Pressable>
      <Pressable
        onPress={() => onToggleMyList(item)}
        hitSlop={8}
        style={[styles.myListBtn, inMyList && styles.myListBtnActive]}
      >
        {inMyList ? (
          <Check size={13} color="#FFFFFF" strokeWidth={2.8} />
        ) : (
          <Plus size={14} color="#FFFFFF" strokeWidth={2.5} />
        )}
      </Pressable>
    </View>
  );
});

export default function ViewAll() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isInMyList, toggleMyList } = useLibrary();
  const { section } = useLocalSearchParams();
  const sectionType = section as string;

  const { data: netflixData, isLoading: netflixLoading, isError: netflixError } = useNetflixTop10();
  const { data: releasesData, isLoading: releasesLoading, isError: releasesError } = useNewReleases();
  const { data: kdramaData, isLoading: kdramaLoading, isError: kdramaError } = useTopKDramas();
  const { data: seriesData, isLoading: seriesLoading, isError: seriesError } = usePopularSeries();
  const { data: moviesData, isLoading: moviesLoading, isError: moviesError } = usePopularMovies();
  const { data: indiaData, isLoading: indiaLoading, isError: indiaError } = useTopInIndia();

  const { title, data, isLoading, isError } = useMemo(() => {
    switch (sectionType) {
      case 'netflix-top10':
        return {
          title: 'Top 10 Movies Today',
          data: netflixData || [],
          isLoading: netflixLoading,
          isError: netflixError,
        };
      case 'new-releases':
        return {
          title: 'New on IMAX',
          data: releasesData || [],
          isLoading: releasesLoading,
          isError: releasesError,
        };
      case 'kdrama':
        return {
          title: 'Top K-Dramas',
          data: kdramaData || [],
          isLoading: kdramaLoading,
          isError: kdramaError,
        };
      case 'popular-series':
        return {
          title: 'Binge-Worthy TV Series',
          data: seriesData || [],
          isLoading: seriesLoading,
          isError: seriesError,
        };
      case 'popular-movies':
        return {
          title: 'Blockbuster Movies',
          data: moviesData || [],
          isLoading: moviesLoading,
          isError: moviesError,
        };
      case 'top-india':
        return {
          title: 'Top 10 in India',
          data: indiaData || [],
          isLoading: indiaLoading,
          isError: indiaError,
        };
      default:
        return { title: 'Titles', data: [] as ContentItem[], isLoading: false, isError: true };
    }
  }, [
    sectionType,
    netflixData,
    releasesData,
    kdramaData,
    seriesData,
    moviesData,
    indiaData,
    netflixLoading,
    releasesLoading,
    kdramaLoading,
    seriesLoading,
    moviesLoading,
    indiaLoading,
    netflixError,
    releasesError,
    kdramaError,
    seriesError,
    moviesError,
    indiaError,
  ]);

  if (isLoading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#E50914" />
      </View>
    );
  }

  if (isError) {
    return (
      <View style={styles.centerContainer}>
        <Text style={styles.errorText}>Failed to load content</Text>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Text style={styles.backButtonText}>Go Back</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top + 6 }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={8}>
          <ArrowLeft size={24} color="#FFFFFF" />
        </Pressable>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {title}
        </Text>
        <View style={styles.placeholder} />
      </View>

      <FlatList
        data={data}
        renderItem={({ item }) => (
          <ContentCard
            item={item}
            inMyList={isInMyList(item.id, item.media_type)}
            onToggleMyList={toggleMyList}
            onPress={() =>
              router.push({
                pathname: '/ContentDetail',
                params: { content: JSON.stringify(item) },
              })
            }
          />
        )}
        keyExtractor={(item) => `viewall-${item.media_type}-${item.id}`}
        numColumns={3}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 28 }]}
        columnWrapperStyle={styles.columnWrapper}
        showsVerticalScrollIndicator={false}
        removeClippedSubviews
        ListEmptyComponent={
          <View style={styles.centerContainer}>
            <Text style={styles.emptyText}>No content found</Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 12,
    backgroundColor: '#000000',
  },
  backBtn: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: '#FFFFFF',
    flex: 1,
    marginLeft: 12,
  },
  placeholder: {
    width: 32,
  },
  list: {
    paddingHorizontal: GRID_PADDING,
    paddingTop: 4,
  },
  columnWrapper: {
    gap: GRID_GAP,
    marginBottom: GRID_GAP,
  },
  card: {
    width: POSTER_WIDTH,
    height: POSTER_HEIGHT,
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: '#1C1C1C',
    position: 'relative',
  },
  fullBox: {
    width: '100%',
    height: '100%',
  },
  poster: {
    width: '100%',
    height: '100%',
  },
  myListBtn: {
    position: 'absolute',
    bottom: 5,
    right: 5,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.68)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 5,
  },
  myListBtnActive: {
    backgroundColor: '#E50914',
    borderColor: '#E50914',
  },
  posterFallback: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 8,
    backgroundColor: '#1F1F1F',
  },
  fallbackTitle: {
    color: '#A3A3A3',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
    backgroundColor: '#000000',
  },
  errorText: {
    fontSize: 16,
    color: '#E50914',
    marginBottom: 16,
  },
  backButton: {
    backgroundColor: '#E50914',
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 4,
  },
  backButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  emptyText: {
    fontSize: 15,
    color: '#8C8C8C',
  },
});
