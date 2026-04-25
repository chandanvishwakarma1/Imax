import { ContentItem } from '@/api/getProviders';
import { useSearchContent, useTrending } from '@/hooks/useProviders';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { Calendar, Clock, Film, Search, Star, TrendingUp, Tv, X } from 'lucide-react-native';
import React, { useCallback, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Dimensions,
    FlatList,
    Image,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View
} from 'react-native';

const { width } = Dimensions.get('window');
const ITEM_WIDTH = (width - 48) / 3; // 3 columns with padding
const POSTER_WIDTH = (width - 48) / 3;
const POSTER_HEIGHT = POSTER_WIDTH * 1.5;

// Custom debounce function
function debounce<T extends (...args: any[]) => void>(func: T, wait: number): (...args: Parameters<T>) => void {
    let timeout: number | null = null;
    return function executedFunction(...args: Parameters<T>) {
        const later = () => {
            timeout = null;
            func(...args);
        };
        if (timeout) clearTimeout(timeout);
        timeout = window.setTimeout(later, wait);
    };
}

// Content card component for trending section
function ContentCard({ item, onPress }: {
    item: ContentItem;
    onPress?: () => void;
}) {
    const baseUrl = "https://image.tmdb.org/t/p/w200";
    const title = item.media_type === 'movie' ? item.title : item.name;

    return (
        <TouchableOpacity style={styles.cardContainer} activeOpacity={0.8} onPress={onPress}>
            {/* Poster with Gradient Overlay */}
            <View style={styles.posterContainer}>
                <Image
                    source={{ uri: item.poster_path ? baseUrl + item.poster_path : undefined }}
                    style={styles.cardPosterImage}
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
    );
}

export default function SearchScreen() {
    const router = useRouter();
    const [query, setQuery] = useState('');

    // Recent searches state
    const [recentSearches, setRecentSearches] = useState<string[]>([]);

    // TanStack Query hooks
    const {
        data: searchData,
        isLoading: searchLoading,
        isError: searchError,
        error: searchErrorMsg,
        fetchNextPage,
        hasNextPage,
        isFetchingNextPage,
        refetch
    } = useSearchContent(query);

    const {
        data: trending = [],
        isLoading: trendingLoading,
        isError: trendingError
    } = useTrending('week');

    // Flatten search results
    const results = useMemo(() => {
        return searchData?.pages.flatMap(page => page.items) || [];
    }, [searchData]);

    const addRecentSearch = useCallback((searchQuery: string) => {
        if (!searchQuery.trim()) return;

        setRecentSearches(prev => {
            // Remove if already exists, add to front, keep max 10
            const filtered = prev.filter(s => s.toLowerCase() !== searchQuery.toLowerCase());
            return [searchQuery, ...filtered].slice(0, 10);
        });
    }, []);

    const removeRecentSearch = useCallback((searchQuery: string) => {
        setRecentSearches(prev => prev.filter(s => s !== searchQuery));
    }, []);

    const clearRecentSearches = useCallback(() => {
        setRecentSearches([]);
    }, []);

    const performSearch = useCallback((searchQuery: string) => {
        if (searchQuery.trim()) {
            addRecentSearch(searchQuery);
        }
    }, [addRecentSearch]);

    const debouncedSearch = useMemo(
        () => debounce((searchQuery: string) => {
            setQuery(searchQuery);
            if (searchQuery.trim()) {
                addRecentSearch(searchQuery);
            }
        }, 500),
        [addRecentSearch]
    );

    const handleSearch = useCallback((text: string) => {
        setQuery(text); // Update query immediately for UI responsiveness
        debouncedSearch(text);
    }, [debouncedSearch]);

    const handleRecentSearchPress = useCallback((searchQuery: string) => {
        setQuery(searchQuery);
        addRecentSearch(searchQuery);
    }, [addRecentSearch]);

    const handleContentPress = useCallback((item: ContentItem) => {
        router.push({
            pathname: '/ContentDetail',
            params: { content: JSON.stringify(item) }
        });
    }, [router]);

    const renderSearchResult = useCallback(({ item }: { item: ContentItem }) => {
        const baseUrl = "https://image.tmdb.org/t/p/w200";
        const title = item.media_type === 'movie' ? item.title : item.name;
        const date = item.media_type === 'movie' ? item.release_date : item.first_air_date;

        return (
            <TouchableOpacity
                style={styles.resultItem}
                activeOpacity={0.7}
                onPress={() => handleContentPress(item)}
            >
                <Image
                    source={{ uri: item.poster_path ? baseUrl + item.poster_path : undefined }}
                    style={styles.posterImage}
                    resizeMode="cover"
                />
                <View style={styles.resultContent}>
                    <View style={styles.resultHeader}>
                        <Text style={styles.resultTitle} numberOfLines={2}>
                            {title}
                        </Text>
                        {item.media_type === 'movie' ? (
                            <Film size={16} color="#6b7280" />
                        ) : (
                            <Tv size={16} color="#6b7280" />
                        )}
                    </View>
                    <Text style={styles.resultOverview} numberOfLines={2}>
                        {item.overview}
                    </Text>
                    <View style={styles.resultMeta}>
                        <View style={styles.metaItem}>
                            <Star size={14} color="#f59e0b" />
                            <Text style={styles.metaText}>{item.vote_average.toFixed(1)}</Text>
                        </View>
                        <View style={styles.metaItem}>
                            <Calendar size={14} color="#6b7280" />
                            <Text style={styles.metaText}>{date?.split('-')[0] || 'N/A'}</Text>
                        </View>
                    </View>
                </View>
            </TouchableOpacity>
        );
    }, []);

    // Show search results if query exists
    const showSearchResults = query.trim().length > 0;
    return (
        <View style={styles.container}>
            {/* Header */}
            <View style={styles.header}>
                <Text style={styles.headerTitle}>IMAX</Text>
                <TouchableOpacity onPress={() => router.back()} style={styles.closeButton}>
                    <X size={24} color="#374151" />
                </TouchableOpacity>
            </View>
            {/* Search Input */}
            <View style={styles.searchContainer}>
                <Search size={20} color="#6b7280" style={styles.searchIcon} />
                <TextInput
                    style={styles.searchInput}
                    placeholder="Search movies, TV shows..."
                    placeholderTextColor="#9ca3af"
                    value={query}
                    onChangeText={handleSearch}
                    autoFocus
                    returnKeyType="search"
                    // onSubmitEditing={() => {
                    //     if (query.trim()) {
                    //         setQuery(query);
                    //         addRecentSearch(query);
                    //     }
                    // }}
                />
                {query.length > 0 && (
                    <TouchableOpacity onPress={() => handleSearch('')} style={styles.clearButton}>
                        <X size={18} color="#9ca3af" />
                    </TouchableOpacity>
                )}
            </View>

            {/* Content */}
            {showSearchResults ? (
                // Search Results
                searchLoading && results.length === 0 ? (
                    <View style={styles.centerContainer}>
                        <ActivityIndicator size="large" color="#2563eb" />
                        <Text style={styles.loadingText}>Searching...</Text>
                    </View>
                ) : searchError ? (
                    <View style={styles.centerContainer}>
                        <Text style={styles.errorText}>
                            {searchErrorMsg instanceof Error ? searchErrorMsg.message : 'Search failed'}
                        </Text>
                        <TouchableOpacity
                            onPress={() => refetch()}
                            style={styles.retryButton}
                        >
                            <Text style={styles.retryText}>Try Again</Text>
                        </TouchableOpacity>
                    </View>
                ) : results.length === 0 ? (
                    <View style={styles.centerContainer}>
                        <Text style={styles.emptyText}>No results found for "{query}"</Text>
                    </View>
                ) : (
                    <FlatList
                        data={results}
                        renderItem={renderSearchResult}
                        keyExtractor={(item) => `search-${item.id}-${item.media_type}`}
                        contentContainerStyle={styles.listContent}
                        onEndReached={() => {
                            if (hasNextPage && !isFetchingNextPage) {
                                fetchNextPage();
                            }
                        }}
                        onEndReachedThreshold={0.5}
                        ListFooterComponent={
                            isFetchingNextPage ? (
                                <View style={styles.loadingMoreContainer}>
                                    <ActivityIndicator size="small" color="#2563eb" />
                                    <Text style={styles.loadingMoreText}>Loading more...</Text>
                                </View>
                            ) : null
                        }
                    />
                )
            ) : (
                // Default View - Recent Searches & Trending
                <ScrollView
                    style={styles.scrollContainer}
                    showsVerticalScrollIndicator={false}
                >
                    {/* Recent Searches */}
                    {recentSearches.length > 0 && (
                        <View style={styles.section}>
                            <View style={styles.sectionHeader}>
                                <View style={styles.sectionTitleContainer}>
                                    <Clock size={18} color="#6b7280" />
                                    <Text style={styles.sectionTitle}>Recent Searches</Text>
                                </View>
                                <TouchableOpacity onPress={clearRecentSearches}>
                                    <Text style={styles.clearText}>Clear</Text>
                                </TouchableOpacity>
                            </View>
                            <View style={styles.recentSearchesContainer}>
                                {recentSearches.map((searchQuery, index) => (
                                    <View key={index} style={styles.recentSearchItem}>
                                        <TouchableOpacity
                                            style={styles.recentSearchButton}
                                            onPress={() => handleRecentSearchPress(searchQuery)}
                                        >
                                            <Text style={styles.recentSearchText}>{searchQuery}</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                            onPress={() => removeRecentSearch(searchQuery)}
                                            style={styles.removeButton}
                                        >
                                            <X size={14} color="#9ca3af" />
                                        </TouchableOpacity>
                                    </View>
                                ))}
                            </View>
                        </View>
                    )}


                    {/* Trending Now */}
                    <View style={styles.section}>
                        <View style={styles.sectionTitleContainer} className='px-6 mb-3'>
                            <TrendingUp size={18} color="#ef4444" />
                            <Text style={styles.sectionTitle}>Trending Now</Text>
                        </View>

                        {trendingLoading ? (
                            <View style={styles.trendingLoadingContainer}>
                                <ActivityIndicator size="small" color="#2563eb" />
                            </View>
                        ) : trendingError ? (
                            <View style={styles.centerContainer}>
                                <Text style={styles.errorText}>Failed to load trending content</Text>
                            </View>
                        ) : (
                            <View style={styles.trendingGrid}>
                                {trending.slice(0, 10).map((item) => (
                                    <ContentCard
                                        key={`trending-${item.id}`}
                                        item={item}
                                        onPress={() => handleContentPress(item)}
                                    />
                                ))}
                            </View>
                        )}
                    </View>
                </ScrollView>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#f9fafb',
    },
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingTop: 16,
        paddingBottom: 12,
        backgroundColor: '#ffffff',
        borderBottomWidth: 1,
        borderBottomColor: '#e5e7eb',
    },
    headerTitle: {
        fontSize: 20,
        fontWeight: 'bold',
        color: '#111827',
    },
    closeButton: {
        padding: 4,
    },
    clearButton: {
        padding: 4,
    },
    searchContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#ffffff',
        margin: 16,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: '#e5e7eb',
    },
    searchIcon: {
        marginRight: 8,
    },
    searchInput: {
        flex: 1,
        fontSize: 16,
        color: '#111827',
        paddingVertical: 0,
    },
    scrollContainer: {
        flex: 1,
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
    sectionTitleContainer: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    sectionTitle: {
        fontSize: 18,
        fontWeight: '700',
        color: '#111827',
        marginLeft: 8,
    },
    clearText: {
        fontSize: 14,
        color: '#ef4444',
        fontWeight: '500',
    },
    recentSearchesContainer: {
        paddingHorizontal: 16,
    },
    recentSearchItem: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 10,
        borderBottomWidth: 1,
        borderBottomColor: '#e5e7eb',
    },
    recentSearchButton: {
        flex: 1,
    },
    recentSearchText: {
        fontSize: 15,
        color: '#374151',
    },
    removeButton: {
        padding: 4,
    },
    trendingLoadingContainer: {
        paddingVertical: 20,
        alignItems: 'center',
    },
    trendingGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        paddingHorizontal: 16,
        justifyContent: 'space-between',
    },
    cardContainer: {
        width: POSTER_WIDTH,
        marginBottom: 16,
    },
    posterContainer: {
        position: 'relative',
        width: POSTER_WIDTH,
        height: POSTER_HEIGHT,
        borderRadius: 8,
        overflow: 'hidden',
    },
    cardPosterImage: {
        width: POSTER_WIDTH,
        height: POSTER_HEIGHT,
        borderRadius: 8,
        backgroundColor: '#f3f4f6',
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
        fontSize: 13,
        fontWeight: '600',
        color: '#111827',
        marginTop: 8,
        lineHeight: 18,
    },
    trendingGridItem: {
        width: ITEM_WIDTH,
        marginBottom: 16,
    },
    trendingGridPoster: {
        width: ITEM_WIDTH,
        height: ITEM_WIDTH * 1.5,
        borderRadius: 8,
        backgroundColor: '#f3f4f6',
    },
    trendingGridTitle: {
        fontSize: 13,
        fontWeight: '600',
        color: '#111827',
        marginTop: 8,
        lineHeight: 18,
    },
    trendingGridMeta: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 4,
    },
    trendingGridRating: {
        marginLeft: 4,
        fontSize: 12,
        color: '#6b7280',
        fontWeight: '500',
    },
    centerContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 32,
    },
    loadingText: {
        marginTop: 12,
        fontSize: 16,
        color: '#6b7280',
    },
    errorText: {
        fontSize: 16,
        color: '#ef4444',
        textAlign: 'center',
        marginBottom: 16,
    },
    retryButton: {
        backgroundColor: '#2563eb',
        paddingHorizontal: 24,
        paddingVertical: 10,
        borderRadius: 8,
    },
    retryText: {
        color: '#ffffff',
        fontWeight: '600',
    },
    emptyText: {
        fontSize: 16,
        color: '#6b7280',
        textAlign: 'center',
        marginTop: 12,
    },
    listContent: {
        padding: 16,
    },
    resultItem: {
        flexDirection: 'row',
        backgroundColor: '#ffffff',
        borderRadius: 12,
        marginBottom: 12,
        padding: 12,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.05,
        shadowRadius: 2,
        elevation: 2,
    },
    posterImage: {
        width: 80,
        height: 120,
        borderRadius: 8,
        backgroundColor: '#f3f4f6',
    },
    resultContent: {
        flex: 1,
        marginLeft: 12,
        justifyContent: 'space-between',
    },
    resultHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
    },
    resultTitle: {
        fontSize: 16,
        fontWeight: '700',
        color: '#111827',
        flex: 1,
        marginRight: 8,
        lineHeight: 22,
    },
    resultOverview: {
        fontSize: 13,
        color: '#6b7280',
        marginTop: 4,
        lineHeight: 18,
    },
    resultMeta: {
        flexDirection: 'row',
        marginTop: 8,
    },
    metaItem: {
        flexDirection: 'row',
        alignItems: 'center',
        marginRight: 16,
    },
    metaText: {
        marginLeft: 4,
        fontSize: 13,
        color: '#6b7280',
        fontWeight: '500',
    },
    loadingMoreContainer: {
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        paddingVertical: 16,
    },
    loadingMoreText: {
        marginLeft: 8,
        fontSize: 14,
        color: '#6b7280',
    },
});