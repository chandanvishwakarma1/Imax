import { ContentItem } from '@/api/getProviders'
import {
  useNewKDramaReleases,
  usePopularKDramas,
  useTopKDramasInIndia
} from '@/hooks/useProviders'
import { LinearGradient } from 'expo-linear-gradient'
import { useRouter } from 'expo-router'
import { Star } from 'lucide-react-native'
import React from 'react'
import {
  ActivityIndicator,
  Dimensions,
  Image,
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
  onContentPress,
  showNumbers = false
}: {
  title: string
  data?: ContentItem[]
  isLoading: boolean
  isError: boolean
  onContentPress: (item: ContentItem) => void
  showNumbers?: boolean
}) {
  if (isError) return null

  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{title}</Text>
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
      <View style={styles.posterContainer}>
        <Image
          source={{ uri: item.poster_path ? baseUrl + item.poster_path : undefined }}
          style={styles.posterImage}
          resizeMode="cover"
        />
        <LinearGradient
          colors={['transparent', 'rgba(0,0,0,0.85)']}
          locations={[0.75, 1]}
          style={styles.gradientOverlay}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
        />
        {showNumber && (
          <View style={styles.rankBadge}>
            <Text style={styles.rankText}>{index + 1}</Text>
          </View>
        )}
        <View style={styles.ratingContainer}>
          <Star size={12} color="#fbbf24" fill="#fbbf24" />
          <Text style={styles.ratingText}>
            {item.vote_average.toFixed(1)}
          </Text>
        </View>
      </View>
      <Text style={styles.cardTitle} numberOfLines={2}>
        {title}
      </Text>
    </TouchableOpacity>
  )
}

export default function KDramaScreen() {
  const router = useRouter()

  const { data: trending = [], isLoading: trendingLoading, isError: trendingError } = usePopularKDramas()
  const { data: newReleases = [], isLoading: releasesLoading, isError: releasesError } = useNewKDramaReleases()
  const { data: popular = [], isLoading: popularLoading, isError: popularError } = usePopularKDramas()
  const { data: topInIndia = [], isLoading: indiaLoading, isError: indiaError } = useTopKDramasInIndia()

  const handleContentPress = (item: ContentItem) => {
    router.push({
      pathname: '/ContentDetail',
      params: { content: JSON.stringify(item) }
    })
  }

  const isLoading = trendingLoading && releasesLoading && popularLoading && indiaLoading

  if (isLoading) {
    return (
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>K-Drama</Text>
        </View>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#ef4444" />
        </View>
      </View>
    )
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>K-Drama</Text>
      </View>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        <View style={styles.heroBanner}>
          <View style={styles.heroContent}>
            <Text style={styles.heroTitle}>Top K-Dramas</Text>
            <Text style={styles.heroSubtitle}>Best Korean TV shows</Text>
          </View>
        </View>

        <HorizontalSection
          title="Top 10 This Week"
          data={trending}
          isLoading={trendingLoading}
          isError={trendingError}
          showNumbers
          onContentPress={handleContentPress}
        />

        <HorizontalSection
          title="New Releases"
          data={newReleases}
          isLoading={releasesLoading}
          isError={releasesError}
          onContentPress={handleContentPress}
        />

        <HorizontalSection
          title="Popular"
          data={popular}
          isLoading={popularLoading}
          isError={popularError}
          onContentPress={handleContentPress}
        />

        <HorizontalSection
          title="Top 10 in India"
          data={topInIndia}
          isLoading={indiaLoading}
          isError={indiaError}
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
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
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
