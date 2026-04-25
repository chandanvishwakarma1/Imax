import React, { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, TextInput, TouchableOpacity, View, Dimensions } from 'react-native';
import { FlatList } from 'react-native-gesture-handler';
import { Search } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { useProviders } from '@/hooks/useProviders';
import { Provider, searchProviders } from '@/api/getProviders';

// Constants
const { width } = Dimensions.get('window');
const ITEM_WIDTH = (width - 48) / 3; // 3 columns with padding
const PAGE_SIZE = 20;

// Custom debounce function
function debounce<T extends (...args: any[]) => void>(
    func: T,
    wait: number
): (...args: Parameters<T>) => void {
    let timeout: number | null = null;
    
    return function executedFunction(...args: Parameters<T>) {
        const later = () => {
            timeout = null;
            func(...args);
        };
        
        if (timeout) {
            clearTimeout(timeout);
        }
        timeout = window.setTimeout(later, wait);
    };
}

// Component for individual provider item
const ProviderItem = React.memo(({ item, onPress }: { item: Provider; onPress: (provider: Provider) => void }) => {
    const baseUrl = "https://image.tmdb.org/t/p/original";
    
    return (
        <TouchableOpacity 
            className='flex items-center mb-4' 
            style={styles.providerItem}
            onPress={() => onPress(item)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`View ${item.provider_name} content`}
        >
            <View className='w-24 h-24 bg-gray-200 rounded-xl overflow-hidden shadow-sm' style={styles.imageContainer}>
                <Image 
                    source={{ uri: baseUrl + item.logo_path }} 
                    style={styles.providerImage}
                    resizeMode="contain"
                    onError={() => console.log(`Failed to load image for ${item.provider_name}`)}
                />
            </View>
            <Text 
                className='text-center mt-2 text-sm font-medium text-gray-800'
                style={styles.providerName}
                numberOfLines={2}
            >
                {item.provider_name}
            </Text>
        </TouchableOpacity>
    );
});

// Loading component
const LoadingComponent = () => (
    <View className='flex-1 justify-center items-center'>
        <ActivityIndicator size="large" color="#2563eb" />
        <Text className='mt-4 text-gray-600'>Loading providers...</Text>
    </View>
);

// Error component
const ErrorComponent = ({ error, onRetry }: { error: string; onRetry: () => void }) => (
    <View className='flex-1 justify-center items-center px-4'>
        <Text className='text-red-600 text-center mb-4 font-medium'>{error}</Text>
        <TouchableOpacity 
            onPress={onRetry}
            className='bg-blue-600 px-6 py-3 rounded-lg'
        >
            <Text className='text-white font-semibold'>Try Again</Text>
        </TouchableOpacity>
    </View>
);

// Empty state component
const EmptyState = ({ message }: { message: string }) => (
    <View className='flex-1 justify-center items-center'>
        <Text className='text-gray-500 text-center'>{message}</Text>
    </View>
);

// Search input component
const SearchInput = ({ value, onChangeText }: { value: string; onChangeText: (text: string) => void }) => (
    <View className='border-2 border-gray-200 rounded-xl mt-3 px-3 py-2 justify-between flex-row items-center bg-white shadow-sm'>
        <TextInput
            placeholder='Search providers...'
            placeholderTextColor="#9ca3af"
            className='flex-1 text-base'
            value={value}
            onChangeText={onChangeText}
            accessibilityLabel="Search providers input"
            accessibilityHint="Type to search for streaming providers"
        />
        <Search size={20} color="#6b7280" />
    </View>
);

// Main component
export default function AllProviders() {
    const router = useRouter();
    const { data: allData = [], isLoading, isError, error, refetch } = useProviders();
    
    const [searchQuery, setSearchQuery] = useState('');
    const [displayCount, setDisplayCount] = useState(PAGE_SIZE);
    
    // Refs for FlatList
    const flatListRef = useRef<FlatList>(null);

    // Client-side search
    const filteredData = useMemo(() => {
        if (!searchQuery.trim()) return allData;
        return searchProviders(allData, searchQuery);
    }, [allData, searchQuery]);

    // Paginated data
    const displayData = useMemo(() => {
        return filteredData.slice(0, displayCount);
    }, [filteredData, displayCount]);

    const hasMore = displayData.length < filteredData.length;

    // Handle retry functionality
    const handleRetry = useCallback(() => {
        refetch();
    }, [refetch]);

    // Handle navigation to provider detail
    const handleProviderPress = useCallback((provider: Provider) => {
        router.push({
            pathname: '/ProviderDetail',
            params: { 
                provider: JSON.stringify(provider),
                providerId: provider.provider_id.toString()
            }
        });
    }, [router]);

    // Handle load more
    const loadMore = useCallback(() => {
        if (!hasMore) return;
        setDisplayCount(prev => prev + PAGE_SIZE);
    }, [hasMore]);

    // Handle end reached
    const handleEndReached = useCallback(() => {
        if (hasMore && !searchQuery) {
            loadMore();
        }
    }, [hasMore, searchQuery, loadMore]);

    // Debounced search
    const debouncedSearch = useMemo(
        () => debounce((query: string) => {
            setSearchQuery(query);
            setDisplayCount(PAGE_SIZE);
        }, 300),
        []
    );

    const handleSearch = useCallback((query: string) => {
        debouncedSearch(query);
    }, [debouncedSearch]);

    // Show loading state
    if (isLoading) {
        return <LoadingComponent />;
    }

    // Show error state
    if (isError) {
        const errorMessage = error instanceof Error ? error.message : 'Failed to load providers';
        return <ErrorComponent error={errorMessage} onRetry={handleRetry} />;
    }

    // Show empty state when no data
    if (allData.length === 0) {
        return <EmptyState message="No providers available at the moment." />;
    }

    const showSearchResults = searchQuery.length > 0;

    return (
        <View className='flex-1 px-6 bg-gray-50'>
            {/* Search Input */}
            <SearchInput value={searchQuery} onChangeText={handleSearch} />

            {/* Search Results Header */}
            {showSearchResults && (
                <View className='mt-4'>
                    <Text className='text-lg font-semibold text-gray-800'>
                        Search Results ({filteredData.length})
                    </Text>
                    {filteredData.length === 0 && (
                        <Text className='text-gray-500 mt-2'>No providers found for "{searchQuery}"</Text>
                    )}
                </View>
            )}

            {/* All Providers Header */}
            {!showSearchResults && (
                <Text className='font-bold text-2xl mt-4 text-gray-800'>All Providers</Text>
            )}

            {/* Providers List */}
            <FlatList
                ref={flatListRef}
                data={displayData}
                renderItem={({ item }) => (
                    <ProviderItem 
                        item={item} 
                        onPress={handleProviderPress}
                    />
                )}
                keyExtractor={(item) => `provider-${item.provider_id}`}
                numColumns={3}
                columnWrapperStyle={styles.columnWrapper}
                contentContainerStyle={styles.listContainer}
                onEndReached={handleEndReached}
                onEndReachedThreshold={0.5}
                showsVerticalScrollIndicator={false}
                ListFooterComponent={
                    hasMore ? (
                        <View className='py-4 justify-center items-center'>
                            <ActivityIndicator size="small" color="#2563eb" />
                            <Text className='mt-2 text-gray-600 text-sm'>Loading more...</Text>
                        </View>
                    ) : null
                }
                ListEmptyComponent={
                    displayData.length === 0 ? (
                        <EmptyState message={showSearchResults ? `No providers found for "${searchQuery}"` : "No providers available"} />
                    ) : null
                }
                removeClippedSubviews={true}
                maxToRenderPerBatch={10}
                updateCellsBatchingPeriod={50}
                initialNumToRender={10}
                windowSize={10}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    providerItem: {
        width: ITEM_WIDTH,
        marginBottom: 16,
    },
    imageContainer: {
        shadowColor: '#000',
        shadowOffset: {
            width: 0,
            height: 2,
        },
        shadowOpacity: 0.1,
        shadowRadius: 4,
        elevation: 3,
    },
    providerImage: {
        width: '100%',
        height: '100%',
        backgroundColor: '#f3f4f6',
    },
    providerName: {
        maxWidth: ITEM_WIDTH,
        lineHeight: 18,
    },
    columnWrapper: {
        justifyContent: 'space-between',
    },
    listContainer: {
        paddingBottom: 20,
    },
});