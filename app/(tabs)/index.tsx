import { ContentItem } from '@/api/getProviders'
import HeroBanner from '@/components/HeroBanner'
import {
  useNetflixTop10,
  useNewReleases,
  usePopularMovies,
  usePopularSeries,
  useTopInIndia,
  useTopKDramas
} from '@/hooks/useProviders'
import { LinearGradient } from 'expo-linear-gradient'
import { useRouter } from 'expo-router'
import { ChevronRight, Search, Star } from 'lucide-react-native'
import React from 'react'
import {
  ActivityIndicator,
  Dimensions,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native'

const { width } = Dimensions.get('window')
const POSTER_WIDTH = 120
const POSTER_HEIGHT = 180

// Horizontal section component
function HorizontalSection({
  title,
  data = [],
  isLoading,
  isError,
  onViewAll,
  showNumbers = false,
  onContentPress
}: {
  title: string
  data?: ContentItem[]
  isLoading: boolean
  isError: boolean
  onViewAll: () => void
  showNumbers?: boolean
  onContentPress: (item: ContentItem) => void
}) {
  if (isError) return null

  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{title}</Text>
        <Pressable onPress={onViewAll} style={styles.viewAllButton}>
          <Text style={styles.viewAllText}>View All</Text>
          <ChevronRight size={16} color="#ef4444" />
        </Pressable>
      </View>

      {isLoading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="small" color="#ef4444" />
        </View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.horizontalList}
        >
          {data.map((item, index) => (
            <ContentCard
              key={`${title}-${item.id}`}
              item={item}
              index={index}
              showNumber={showNumbers}
              onPress={() => onContentPress(item)}
            />
          ))}
        </ScrollView>
      )}
    </View>
  )
}

// Content card component
function ContentCard({ item, index, showNumber = false, onPress }: {
  item: ContentItem;
  index: number;
  showNumber?: boolean;
  onPress?: () => void;
}) {
  const baseUrl = "https://image.tmdb.org/t/p/w200"
  const title = item.media_type === 'movie' ? item.title : item.name

  return (
    <TouchableOpacity style={styles.cardContainer} activeOpacity={0.8} onPress={onPress}>
      {/* Rank Badge - Only for top-10 sections */}
      {showNumber && (
        <View style={styles.rankBadge}>
          <Text style={styles.rankText}>{index + 1}</Text>
        </View>
      )}

      {/* Poster with Gradient Overlay */}
      <View style={styles.posterContainer}>
        <Image
          source={{ uri: item.poster_path ? baseUrl + item.poster_path : undefined }}
          style={styles.posterImage}
          resizeMode="cover"
        />

        {/* Gradient Overlay - Bottom to Top (25% height) */}
        <LinearGradient
          colors={['transparent', 'rgba(0,0,0,0.85)']}
          locations={[0.75, 1]}
          style={styles.gradientOverlay}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
        />

        {/* Rating - Bottom Left */}
        <View style={styles.ratingContainer}>
          <Star size={12} color="#fbbf24" fill="#fbbf24" />
          <Text style={styles.ratingText}>
            {item.vote_average.toFixed(1)}
          </Text>
        </View>
      </View>

      {/* Title */}
      <Text style={styles.cardTitle} numberOfLines={2}>
        {title}
      </Text>
    </TouchableOpacity>
  )
}

// Main component
export default function Index() {
  const router = useRouter()

  // Fetch all sections data
  const { data: netflixTop10 = [], isLoading: netflixLoading, isError: netflixError } = useNetflixTop10()
  const { data: newReleases = [], isLoading: releasesLoading, isError: releasesError } = useNewReleases()
  const { data: kdrama = [], isLoading: kdramaLoading, isError: kdramaError } = useTopKDramas()
  const { data: popularSeries = [], isLoading: seriesLoading, isError: seriesError } = usePopularSeries()
  const { data: popularMovies = [], isLoading: moviesLoading, isError: moviesError } = usePopularMovies()
  const { data: topInIndia = [], isLoading: indiaLoading, isError: indiaError } = useTopInIndia()

  const handleViewAll = (section: string) => {
    router.push({
      pathname: '/ViewAll',
      params: { section }
    })
  }

  const handleContentPress = (item: ContentItem) => {
    router.push({
      pathname: '/ContentDetail',
      params: { content: JSON.stringify(item) }
    })
  }

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>IMAX</Text>
        <View style={styles.headerActions}>
          {/* <Pressable onPress={() => router.push('/(tabs)/downloads')} style={styles.iconButton}>
            <Download size={24} color="#374151" />
          </Pressable> */}
          <Pressable onPress={() => router.push('/(tabs)/search')} style={styles.iconButton}>
            <Search size={24} color="#374151" />
          </Pressable>
        </View>
      </View>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {/* Featured Hero Banner */}
        <HeroBanner
          item={netflixTop10[0] ?? newReleases[0] ?? null}
          onPress={handleContentPress}
          onPlay={handleContentPress}
        />

        {/* Top 10 */}
        <HorizontalSection
          title="Top 10 This Week"
          data={netflixTop10}
          isLoading={netflixLoading}
          isError={netflixError}
          onViewAll={() => handleViewAll('netflix-top10')}
          showNumbers
          onContentPress={handleContentPress}
        />

        {/* New Releases */}
        <HorizontalSection
          title="New Releases"
          data={newReleases}
          isLoading={releasesLoading}
          isError={releasesError}
          onViewAll={() => handleViewAll('new-releases')}
          onContentPress={handleContentPress}
        />


        {/* Top 10 K-Drama */}
        <HorizontalSection
          title="Top 10 K-Drama"
          data={kdrama}
          isLoading={kdramaLoading}
          isError={kdramaError}
          onViewAll={() => handleViewAll('kdrama')}
          showNumbers
          onContentPress={handleContentPress}
        />

        {/* Popular Series */}
        <HorizontalSection
          title="Popular Series"
          data={popularSeries}
          isLoading={seriesLoading}
          isError={seriesError}
          onViewAll={() => handleViewAll('popular-series')}
          onContentPress={handleContentPress}
        />

        {/* Popular Movies */}
        <HorizontalSection
          title="Popular Movies"
          data={popularMovies}
          isLoading={moviesLoading}
          isError={moviesError}
          onViewAll={() => handleViewAll('popular-movies')}
          onContentPress={handleContentPress}
        />

        {/* Top 10 in India */}
        <HorizontalSection
          title="Top 10 in India"
          data={topInIndia}
          isLoading={indiaLoading}
          isError={indiaError}
          onViewAll={() => handleViewAll('top-india')}
          showNumbers
          onContentPress={handleContentPress}
        />
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
    backgroundColor: '#000000',
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: '900',
    color: '#e50914',
    letterSpacing: -1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconButton: {
    padding: 8,
  },
  scrollContent: {
    paddingBottom: 24,
  },
  heroBanner: {
    height: 200,
    backgroundColor: '#1a1a1a',
    marginHorizontal: 16,
    borderRadius: 12,
    marginBottom: 24,
    justifyContent: 'flex-end',
    padding: 16,
  },
  heroContent: {
    backgroundColor: 'rgba(0,0,0,0.6)',
    padding: 12,
    borderRadius: 8,
  },
  heroTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#ffffff',
  },
  heroSubtitle: {
    fontSize: 14,
    color: '#a3a3a3',
    marginTop: 4,
  },
  section: {
    marginBottom: 24,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#ffffff',
  },
  viewAllButton: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  viewAllText: {
    fontSize: 14,
    color: '#ef4444',
    fontWeight: '500',
  },
  loadingContainer: {
    paddingVertical: 20,
    alignItems: 'center',
  },
  horizontalList: {
    paddingHorizontal: 16,
    gap: 12,
  },
  cardContainer: {
    width: POSTER_WIDTH,
    position: 'relative',
  },
  rankBadge: {
    position: 'absolute',
    top: -8,
    left: -8,
    zIndex: 10,
    backgroundColor: '#e50914',
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.5,
    shadowRadius: 4,
    elevation: 5,
  },
  rankText: {
    color: '#ffffff',
    fontWeight: 'bold',
    fontSize: 14,
  },
  posterContainer: {
    position: 'relative',
    width: POSTER_WIDTH,
    height: POSTER_HEIGHT,
    borderRadius: 8,
    overflow: 'hidden',
  },
  posterImage: {
    width: POSTER_WIDTH,
    height: POSTER_HEIGHT,
    borderRadius: 8,
    backgroundColor: '#262626',
  },
  gradientOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: '25%',
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
  },
  ratingContainer: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 4,
    gap: 4,
  },
  ratingText: {
    color: '#fbbf24',
    fontSize: 11,
    fontWeight: '700',
  },
  cardTitle: {
    fontSize: 12,
    fontWeight: '500',
    color: '#d4d4d4',
    marginTop: 8,
    lineHeight: 16,
  },
})
