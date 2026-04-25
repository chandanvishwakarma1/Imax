import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Image, StyleSheet, Text, TouchableOpacity, View, Dimensions, Modal } from 'react-native';
import { ArrowLeft, Filter, Star, Calendar, Tv, Film, Search } from 'lucide-react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useProviderContent } from '@/hooks/useProviders';
import { Provider, ContentItem } from '@/api/getProviders';

// Constants
const { width } = Dimensions.get('window');

// Type definitions
export interface Genre {
    id: number;
    name: string;
}

// Genre list from TMDB
const GENRES: Genre[] = [
    { id: 28, name: 'Action' },
    { id: 12, name: 'Adventure' },
    { id: 16, name: 'Animation' },
    { id: 35, name: 'Comedy' },
    { id: 80, name: 'Crime' },
    { id: 99, name: 'Documentary' },
    { id: 18, name: 'Drama' },
    { id: 10751, name: 'Family' },
    { id: 14, name: 'Fantasy' },
    { id: 36, name: 'History' },
    { id: 27, name: 'Horror' },
    { id: 10402, name: 'Music' },
    { id: 9648, name: 'Mystery' },
    { id: 10749, name: 'Romance' },
    { id: 878, name: 'Science Fiction' },
    { id: 10770, name: 'TV Movie' },
    { id: 53, name: 'Thriller' },
    { id: 10752, name: 'War' },
    { id: 37, name: 'Western' }
];

// Filter types
type MediaType = 'all' | 'movie' | 'tv';
type SortOption = 'newest' | 'oldest' | 'highest_rated';
type YearRange = 'all' | '2020s' | '2010s' | '2000s' | '1990s' | 'older';

// Filter hook
const useFilters = (content: ContentItem[]) => {
    const [mediaType, setMediaType] = useState<MediaType>('all');
    const [sortOption, setSortOption] = useState<SortOption>('newest');
    const [yearRange, setYearRange] = useState<YearRange>('all');
    const [selectedGenres, setSelectedGenres] = useState<number[]>([]);
    const [isFilterModalVisible, setIsFilterModalVisible] = useState(false);

    const filteredContent = useMemo(() => {
        let filtered = [...content];

        // Filter by media type
        if (mediaType !== 'all') {
            filtered = filtered.filter(item => item.media_type === mediaType);
        }

        // Filter by year range
        if (yearRange !== 'all') {
            filtered = filtered.filter(item => {
                const date = item.media_type === 'movie' ? item.release_date : item.first_air_date;
                if (!date) return true;
                
                const year = parseInt(date.split('-')[0]);
                switch (yearRange) {
                    case '2020s': return year >= 2020;
                    case '2010s': return year >= 2010 && year < 2020;
                    case '2000s': return year >= 2000 && year < 2010;
                    case '1990s': return year >= 1990 && year < 2000;
                    case 'older': return year < 1990;
                    default: return true;
                }
            });
        }

        // Filter by genres
        if (selectedGenres.length > 0) {
            filtered = filtered.filter(item => 
                selectedGenres.some(genreId => item.genre_ids.includes(genreId))
            );
        }

        // Sort content
        filtered.sort((a, b) => {
            const dateA = a.media_type === 'movie' ? a.release_date : a.first_air_date;
            const dateB = b.media_type === 'movie' ? b.release_date : b.first_air_date;
            const ratingA = a.vote_average;
            const ratingB = b.vote_average;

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
                    return ratingB - ratingA;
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
        resetFilters
    };
};

// Components
const ContentCard = React.memo(({ item }: { item: ContentItem }) => {
    const baseUrl = "https://image.tmdb.org/t/p/w500";
    const title = item.media_type === 'movie' ? item.title : item.name;
    const date = item.media_type === 'movie' ? item.release_date : item.first_air_date;
    
    return (
        <View className='flex-row bg-white rounded-xl p-3 mb-3 shadow-sm' style={styles.contentItem}>
            <Image 
                source={{ uri: baseUrl + item.poster_path }} 
                style={styles.posterImage}
                className='rounded-lg'
            />
            <View className='flex-1 ml-3 justify-between'>
                <View>
                    <Text className='font-bold text-lg text-gray-900' style={styles.title} numberOfLines={2}>
                        {title}
                    </Text>
                    <Text className='text-sm text-gray-600 mt-1' numberOfLines={3}>
                        {item.overview}
                    </Text>
                </View>
                <View className='flex-row justify-between items-end mt-2'>
                    <View className='flex-row items-center'>
                        <Star size={16} color="#f59e0b" />
                        <Text className='ml-1 text-sm font-medium text-gray-700'>
                            {item.vote_average.toFixed(1)}
                        </Text>
                    </View>
                    <View className='flex-row items-center'>
                        <Calendar size={16} color="#6b7280" />
                        <Text className='ml-1 text-sm text-gray-600'>
                            {date?.split('-')[0] || 'N/A'}
                        </Text>
                    </View>
                </View>
            </View>
        </View>
    );
});

const FilterModal = ({ 
    isVisible, 
    onClose, 
    filters, 
    onReset 
}: { 
    isVisible: boolean; 
    onClose: () => void; 
    filters: ReturnType<typeof useFilters>;
    onReset: () => void;
}) => {
    const { mediaType, setMediaType, sortOption, setSortOption, yearRange, setYearRange, selectedGenres, setSelectedGenres } = filters;

    const mediaTypes = [
        { key: 'all', label: 'All Content', icon: <Filter size={20} color="#6b7280" /> },
        { key: 'movie', label: 'Movies', icon: <Film size={20} color="#6b7280" /> },
        { key: 'tv', label: 'TV Shows', icon: <Tv size={20} color="#6b7280" /> }
    ];

    const sortOptions = [
        { key: 'newest', label: 'Newest First' },
        { key: 'oldest', label: 'Oldest First' },
        { key: 'highest_rated', label: 'Highest Rated' }
    ];

    const yearRanges = [
        { key: 'all', label: 'All Years' },
        { key: '2020s', label: '2020s' },
        { key: '2010s', label: '2010s' },
        { key: '2000s', label: '2000s' },
        { key: '1990s', label: '1990s' },
        { key: 'older', label: 'Older' }
    ];

    const toggleGenre = (genreId: number) => {
        setSelectedGenres(prev => 
            prev.includes(genreId) 
                ? prev.filter(id => id !== genreId)
                : [...prev, genreId]
        );
    };

    return (
        <Modal
            visible={isVisible}
            transparent={true}
            animationType="slide"
            onRequestClose={onClose}
        >
            <View className='flex-1 bg-black bg-opacity-50 justify-end'>
                <View className='bg-white rounded-t-2xl p-4 max-h-3/4'>
                    <View className='flex-row justify-between items-center mb-4'>
                        <Text className='text-xl font-bold text-gray-900'>Filters</Text>
                        <TouchableOpacity onPress={onClose} className='p-2'>
                            <Text className='text-blue-600 font-semibold'>Done</Text>
                        </TouchableOpacity>
                    </View>

                    {/* Media Type Filter */}
                    <View className='mb-4'>
                        <Text className='text-sm font-semibold text-gray-700 mb-2'>Content Type</Text>
                        {mediaTypes.map((type) => (
                            <TouchableOpacity
                                key={type.key}
                                onPress={() => setMediaType(type.key as MediaType)}
                                className='flex-row items-center p-3 rounded-lg mb-2'
                                style={mediaType === type.key ? styles.selectedFilter : styles.unselectedFilter}
                            >
                                {type.icon}
                                <Text className='ml-3 text-base text-gray-800'>{type.label}</Text>
                            </TouchableOpacity>
                        ))}
                    </View>

                    {/* Sort Filter */}
                    <View className='mb-4'>
                        <Text className='text-sm font-semibold text-gray-700 mb-2'>Sort By</Text>
                        {sortOptions.map((option) => (
                            <TouchableOpacity
                                key={option.key}
                                onPress={() => setSortOption(option.key as SortOption)}
                                className='flex-row justify-between items-center p-3 rounded-lg mb-2'
                                style={sortOption === option.key ? styles.selectedFilter : styles.unselectedFilter}
                            >
                                <Text className='text-base text-gray-800'>{option.label}</Text>
                                {sortOption === option.key && (
                                    <View className='w-5 h-5 bg-blue-600 rounded-full' />
                                )}
                            </TouchableOpacity>
                        ))}
                    </View>

                    {/* Year Range Filter */}
                    <View className='mb-4'>
                        <Text className='text-sm font-semibold text-gray-700 mb-2'>Year Range</Text>
                        {yearRanges.map((range) => (
                            <TouchableOpacity
                                key={range.key}
                                onPress={() => setYearRange(range.key as YearRange)}
                                className='flex-row justify-between items-center p-3 rounded-lg mb-2'
                                style={yearRange === range.key ? styles.selectedFilter : styles.unselectedFilter}
                            >
                                <Text className='text-base text-gray-800'>{range.label}</Text>
                                {yearRange === range.key && (
                                    <View className='w-5 h-5 bg-blue-600 rounded-full' />
                                )}
                            </TouchableOpacity>
                        ))}
                    </View>

                    {/* Genre Filter */}
                    <View className='mb-4'>
                        <Text className='text-sm font-semibold text-gray-700 mb-2'>Genres</Text>
                        <View className='flex-row flex-wrap'>
                            {GENRES.map((genre) => (
                                <TouchableOpacity
                                    key={genre.id}
                                    onPress={() => toggleGenre(genre.id)}
                                    className='px-3 py-2 rounded-full m-1'
                                    style={selectedGenres.includes(genre.id) ? styles.selectedFilter : styles.unselectedFilter}
                                >
                                    <Text className={selectedGenres.includes(genre.id) ? 'text-blue-700 font-medium' : 'text-gray-700'}>
                                        {genre.name}
                                    </Text>
                                </TouchableOpacity>
                            ))}
                        </View>
                        {selectedGenres.length > 0 && (
                            <Text className='text-sm text-gray-500 mt-2'>
                                {selectedGenres.length} genre(s) selected
                            </Text>
                        )}
                    </View>

                    {/* Reset Button */}
                    <TouchableOpacity
                        onPress={onReset}
                        className='bg-red-100 border border-red-300 rounded-lg p-3'
                    >
                        <Text className='text-red-600 font-semibold text-center'>Reset Filters</Text>
                    </TouchableOpacity>
                </View>
            </View>
        </Modal>
    );
};

// Main Component
export default function ProviderDetail() {
    const router = useRouter();
    const { provider, providerId } = useLocalSearchParams();
    
    // Parse provider from JSON string
    const parsedProvider = provider ? JSON.parse(provider as string) : null;
    const providerIdNumber = providerId ? parseInt(providerId as string) : 0;

    // Use TanStack Query for content
    const { 
        data, 
        isLoading, 
        isError, 
        error, 
        fetchNextPage, 
        hasNextPage, 
        isFetchingNextPage,
        refetch 
    } = useProviderContent(providerIdNumber);

    // Flatten pages into single array
    const content = useMemo(() => {
        return data?.pages.flatMap(page => page.items) || [];
    }, [data]);

    const filters = useFilters(content);

    const handleBack = useCallback(() => {
        router.back();
    }, [router]);

    const handleSearchPress = useCallback(() => {
        router.push('/(tabs)/search');
    }, [router]);

    // Show loading state
    if (isLoading) {
        return (
            <View className='flex-1 justify-center items-center'>
                <ActivityIndicator size="large" color="#2563eb" />
                <Text className='mt-4 text-gray-600'>Loading content...</Text>
            </View>
        );
    }

    // Show error state
    if (isError) {
        const errorMessage = error instanceof Error ? error.message : 'Failed to load content';
        return (
            <View className='flex-1 justify-center items-center px-4'>
                <Text className='text-red-600 text-center mb-4 font-medium'>{errorMessage}</Text>
                <TouchableOpacity
                    onPress={() => refetch()}
                    className='bg-blue-600 px-6 py-3 rounded-lg'
                >
                    <Text className='text-white font-semibold'>Try Again</Text>
                </TouchableOpacity>
            </View>
        );
    }

    // Handle case where provider data is missing
    if (!parsedProvider || !providerIdNumber) {
        return (
            <View className='flex-1 justify-center items-center'>
                <Text className='text-red-600 text-center mb-4 font-medium'>Invalid provider data</Text>
                <TouchableOpacity
                    onPress={() => router.back()}
                    className='bg-blue-600 px-6 py-3 rounded-lg'
                >
                    <Text className='text-white font-semibold'>Go Back</Text>
                </TouchableOpacity>
            </View>
        );
    }

    return (
        <View className='flex-1 bg-gray-50'>
            {/* Header */}
            <View className='bg-white px-4 py-3 flex-row items-center shadow-sm'>
                <TouchableOpacity onPress={handleBack} className='p-2'>
                    <ArrowLeft size={24} color="#374151" />
                </TouchableOpacity>
                <View className='flex-1 ml-3'>
                    <Text className='font-bold text-xl text-gray-900'>{parsedProvider.provider_name}</Text>
                    <Text className='text-sm text-gray-600'>{filters.filteredContent.length} items found</Text>
                </View>
                <View className='flex-row items-center'>
                    <TouchableOpacity
                        onPress={handleSearchPress}
                        className='p-2 mr-2'
                    >
                        <Search size={24} color="#374151" />
                    </TouchableOpacity>
                    <TouchableOpacity
                        onPress={() => filters.setIsFilterModalVisible(true)}
                        className='flex-row items-center bg-blue-50 px-3 py-2 rounded-full'
                    >
                        <Filter size={20} color="#2563eb" />
                        <Text className='ml-2 text-blue-700 font-medium'>Filters</Text>
                    </TouchableOpacity>
                </View>
            </View>

            {/* Content List */}
            <FlatList
                data={filters.filteredContent}
                renderItem={({ item }) => <ContentCard item={item} />}
                keyExtractor={(item) => `content-${item.id}`}
                contentContainerStyle={styles.listContainer}
                showsVerticalScrollIndicator={false}
                onEndReached={() => {
                    if (hasNextPage && !isFetchingNextPage) {
                        fetchNextPage();
                    }
                }}
                onEndReachedThreshold={0.5}
                ListFooterComponent={
                    isFetchingNextPage ? (
                        <View className='py-4 justify-center items-center'>
                            <ActivityIndicator size="small" color="#2563eb" />
                            <Text className='mt-2 text-gray-600 text-sm'>Loading more...</Text>
                        </View>
                    ) : null
                }
                ListEmptyComponent={
                    <View className='flex-1 justify-center items-center py-10'>
                        <Text className='text-gray-500 text-center'>No content found with current filters.</Text>
                        <TouchableOpacity onPress={filters.resetFilters} className='mt-4'>
                            <Text className='text-blue-600 font-semibold'>Reset Filters</Text>
                        </TouchableOpacity>
                    </View>
                }
            />

            {/* Filter Modal */}
            <FilterModal
                isVisible={filters.isFilterModalVisible}
                onClose={() => filters.setIsFilterModalVisible(false)}
                filters={filters}
                onReset={filters.resetFilters}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    contentItem: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.1,
        shadowRadius: 2,
        elevation: 2,
    },
    posterImage: {
        width: 100,
        height: 150,
        borderRadius: 8,
    },
    title: {
        lineHeight: 24,
    },
    listContainer: {
        padding: 16,
    },
    selectedFilter: {
        backgroundColor: '#eff6ff',
        borderColor: '#bfdbfe',
        borderWidth: 1,
    },
    unselectedFilter: {
        backgroundColor: '#f9fafb',
        borderColor: '#e5e7eb',
        borderWidth: 1,
    },
});