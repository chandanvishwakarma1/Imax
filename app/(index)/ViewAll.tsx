import { ContentItem } from '@/api/getProviders';
import { useNetflixTop10, useNewReleases, usePopularMovies, usePopularSeries, useTopInIndia, useTopKDramas } from '@/hooks/useProviders';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Star } from 'lucide-react-native';
import React, { useMemo } from 'react';
import {
    ActivityIndicator,
    Dimensions,
    FlatList,
    Image,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';

const { width } = Dimensions.get('window');
const POSTER_WIDTH = (width - 48) / 3;
const POSTER_HEIGHT = POSTER_WIDTH * 1.5;

// Content card for grid layout
const ContentCard = React.memo(({ item, onPress }: { item: ContentItem; onPress: () => void }) => {
    const baseUrl = "https://image.tmdb.org/t/p/w200";
    const title = item.media_type === 'movie' ? item.title : item.name;
    const date = item.media_type === 'movie' ? item.release_date : item.first_air_date;

    return (
        <TouchableOpacity style={styles.card} activeOpacity={0.7} onPress={onPress}>
            <Image
                source={{ uri: item.poster_path ? baseUrl + item.poster_path : undefined }}
                style={styles.poster}
                resizeMode="cover"
            />
            <Text style={styles.title} numberOfLines={2}>{title}</Text>
            <View style={styles.meta}>
                <Star size={12} color="#fbbf24" fill="#fbbf24" />
                <Text style={styles.rating}>{item.vote_average.toFixed(1)}</Text>
                <Text style={styles.year}>{date?.split('-')[0] || 'N/A'}</Text>
            </View>
        </TouchableOpacity>
    );
});

export default function ViewAll() {
    const router = useRouter();
    const { section } = useLocalSearchParams();
    const sectionType = section as string;

    // Fetch data based on section type
    const { data: netflixData, isLoading: netflixLoading, isError: netflixError } = useNetflixTop10();
    const { data: releasesData, isLoading: releasesLoading, isError: releasesError } = useNewReleases();
    const { data: kdramaData, isLoading: kdramaLoading, isError: kdramaError } = useTopKDramas();
    const { data: seriesData, isLoading: seriesLoading, isError: seriesError } = usePopularSeries();
    const { data: moviesData, isLoading: moviesLoading, isError: moviesError } = usePopularMovies();
    const { data: indiaData, isLoading: indiaLoading, isError: indiaError } = useTopInIndia();

    // Get the appropriate data based on section
    const { title, data, isLoading, isError } = useMemo(() => {
        switch (sectionType) {
            case 'netflix-top10':
                return { title: 'Top 10 on Netflix', data: netflixData || [], isLoading: netflixLoading, isError: netflixError };
            case 'new-releases':
                return { title: 'New Releases', data: releasesData || [], isLoading: releasesLoading, isError: releasesError };
            case 'kdrama':
                return { title: 'Top 10 K-Drama', data: kdramaData || [], isLoading: kdramaLoading, isError: kdramaError };
            case 'popular-series':
                return { title: 'Popular Series', data: seriesData || [], isLoading: seriesLoading, isError: seriesError };
            case 'popular-movies':
                return { title: 'Popular Movies', data: moviesData || [], isLoading: moviesLoading, isError: moviesError };
            case 'top-india':
                return { title: 'Top 10 in India', data: indiaData || [], isLoading: indiaLoading, isError: indiaError };
            default:
                return { title: 'Content', data: [] as ContentItem[], isLoading: false, isError: true };
        }
    }, [sectionType, netflixData, releasesData, kdramaData, seriesData, moviesData, indiaData, netflixLoading, releasesLoading, kdramaLoading, seriesLoading, moviesLoading, indiaLoading, netflixError, releasesError, kdramaError, seriesError, moviesError, indiaError]);

    if (isLoading) {
        return (
            <View style={styles.centerContainer}>
                <ActivityIndicator size="large" color="#e50914" />
                <Text style={styles.loadingText}>Loading...</Text>
            </View>
        );
    }

    if (isError) {
        return (
            <View style={styles.centerContainer}>
                <Text style={styles.errorText}>Failed to load content</Text>
                <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
                    <Text style={styles.backButtonText}>Go Back</Text>
                </TouchableOpacity>
            </View>
        );
    }

    return (
        <View style={styles.container}>
            {/* Header */}
            <View style={styles.header}>
                <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
                    <ArrowLeft size={24} color="#ffffff" />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>{title}</Text>
                <View style={styles.placeholder} />
            </View>

            {/* Content Grid */}
            <FlatList
                data={data}
                renderItem={({ item }) => (
                    <ContentCard
                        item={item}
                        onPress={() => router.push({
                            pathname: '/ContentDetail',
                            params: { content: JSON.stringify(item) }
                        })}
                    />
                )}
                keyExtractor={(item) => `viewall-${item.id}`}
                numColumns={3}
                contentContainerStyle={styles.list}
                columnWrapperStyle={styles.columnWrapper}
                showsVerticalScrollIndicator={false}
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
        paddingHorizontal: 16,
        paddingTop: 16,
        paddingBottom: 12,
        backgroundColor: '#000000',
    },
    backBtn: {
        padding: 8,
    },
    headerTitle: {
        fontSize: 20,
        fontWeight: 'bold',
        color: '#ffffff',
        flex: 1,
        textAlign: 'center',
    },
    placeholder: {
        width: 40,
    },
    list: {
        padding: 16,
        paddingBottom: 32,
    },
    columnWrapper: {
        justifyContent: 'space-between',
        marginBottom: 16,
    },
    card: {
        width: POSTER_WIDTH,
    },
    poster: {
        width: POSTER_WIDTH,
        height: POSTER_HEIGHT,
        borderRadius: 8,
        backgroundColor: '#262626',
    },
    title: {
        fontSize: 12,
        fontWeight: '600',
        color: '#ffffff',
        marginTop: 8,
        lineHeight: 16,
    },
    meta: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 4,
        gap: 4,
    },
    rating: {
        fontSize: 11,
        color: '#fbbf24',
        fontWeight: '700',
    },
    year: {
        fontSize: 11,
        color: '#9ca3af',
    },
    centerContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: 32,
    },
    loadingText: {
        marginTop: 12,
        fontSize: 16,
        color: '#9ca3af',
    },
    errorText: {
        fontSize: 16,
        color: '#ef4444',
        marginBottom: 16,
    },
    backButton: {
        backgroundColor: '#e50914',
        paddingHorizontal: 24,
        paddingVertical: 10,
        borderRadius: 8,
    },
    backButtonText: {
        color: '#ffffff',
        fontWeight: '600',
    },
    emptyText: {
        fontSize: 16,
        color: '#9ca3af',
    },
});