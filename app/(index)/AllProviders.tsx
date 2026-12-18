import { Provider, searchProviders } from '@/api/getProviders';
import { useProviders } from '@/hooks/useProviders';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { ArrowLeft, Search } from 'lucide-react-native';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const { width } = Dimensions.get('window');
const ITEM_WIDTH = Math.floor((width - 56) / 3);
const PAGE_SIZE = 24;

const ProviderItem = React.memo(function ProviderItem({
  item,
  onPress,
}: {
  item: Provider;
  onPress: (provider: Provider) => void;
}) {
  const baseUrl = 'https://image.tmdb.org/t/p/original';

  return (
    <Pressable
      style={({ pressed }) => [styles.providerItem, pressed && { opacity: 0.78 }]}
      onPress={() => onPress(item)}
      accessibilityRole="button"
      accessibilityLabel={`View ${item.provider_name} content`}
    >
      <View style={styles.imageContainer}>
        <Image
          source={{ uri: baseUrl + item.logo_path }}
          style={styles.providerImage}
          contentFit="contain"
          cachePolicy="memory-disk"
        />
      </View>
      <Text style={styles.providerName} numberOfLines={2}>
        {item.provider_name}
      </Text>
    </Pressable>
  );
});

export default function AllProviders() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { data: allData = [], isLoading, isError, error, refetch } = useProviders();

  const [searchQuery, setSearchQuery] = useState('');
  const [displayCount, setDisplayCount] = useState(PAGE_SIZE);
  const flatListRef = useRef<FlatList<Provider>>(null);

  const filteredData = useMemo(() => {
    if (!searchQuery.trim()) return allData;
    return searchProviders(allData, searchQuery);
  }, [allData, searchQuery]);

  const displayData = useMemo(() => {
    return filteredData.slice(0, displayCount);
  }, [filteredData, displayCount]);

  const hasMore = displayData.length < filteredData.length;

  const handleProviderPress = useCallback(
    (provider: Provider) => {
      router.push({
        pathname: '/ProviderDetail',
        params: {
          provider: JSON.stringify(provider),
          providerId: provider.provider_id.toString(),
        },
      });
    },
    [router]
  );

  const handleEndReached = useCallback(() => {
    if (hasMore && !searchQuery) {
      setDisplayCount((prev) => prev + PAGE_SIZE);
    }
  }, [hasMore, searchQuery]);

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#E50914" />
      </View>
    );
  }

  if (isError) {
    const errorMessage = error instanceof Error ? error.message : 'Failed to load providers';
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>{errorMessage}</Text>
        <Pressable onPress={() => refetch()} style={styles.retryBtn}>
          <Text style={styles.retryText}>Try Again</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top + 8 }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <ArrowLeft size={24} color="#FFFFFF" />
        </Pressable>
        <Text style={styles.headerTitle}>All Providers</Text>
        <View style={{ width: 24 }} />
      </View>

      <View style={styles.searchWrap}>
        <Search size={18} color="#9CA3AF" />
        <TextInput
          placeholder="Search providers..."
          placeholderTextColor="#8C8C8C"
          style={styles.searchInput}
          value={searchQuery}
          onChangeText={(text) => {
            setSearchQuery(text);
            setDisplayCount(PAGE_SIZE);
          }}
        />
      </View>

      <FlatList
        ref={flatListRef}
        data={displayData}
        renderItem={({ item }) => (
          <ProviderItem item={item} onPress={handleProviderPress} />
        )}
        keyExtractor={(item) => `provider-${item.provider_id}`}
        numColumns={3}
        columnWrapperStyle={styles.columnWrapper}
        contentContainerStyle={[styles.listContainer, { paddingBottom: insets.bottom + 24 }]}
        onEndReached={handleEndReached}
        onEndReachedThreshold={0.5}
        showsVerticalScrollIndicator={false}
        ListFooterComponent={
          hasMore ? (
            <View style={styles.footerLoader}>
              <ActivityIndicator size="small" color="#E50914" />
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          displayData.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>
                {searchQuery
                  ? `No providers found for "${searchQuery}"`
                  : 'No providers available'}
              </Text>
            </View>
          ) : undefined
        }
        removeClippedSubviews
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
    paddingHorizontal: 14,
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
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 19,
    fontWeight: '700',
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#222222',
    borderRadius: 6,
    paddingHorizontal: 12,
    height: 42,
    gap: 8,
    marginBottom: 16,
  },
  searchInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 15,
    paddingVertical: 0,
  },
  providerItem: {
    width: ITEM_WIDTH,
    alignItems: 'center',
    marginBottom: 18,
  },
  imageContainer: {
    width: ITEM_WIDTH,
    height: ITEM_WIDTH,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#191919',
  },
  providerImage: {
    width: '100%',
    height: '100%',
  },
  providerName: {
    marginTop: 6,
    color: '#D4D4D4',
    fontSize: 12,
    fontWeight: '500',
    textAlign: 'center',
    lineHeight: 16,
  },
  columnWrapper: {
    gap: 14,
  },
  listContainer: {
    paddingTop: 4,
  },
  footerLoader: {
    paddingVertical: 16,
    alignItems: 'center',
  },
  emptyBox: {
    paddingVertical: 40,
    alignItems: 'center',
  },
  emptyText: {
    color: '#8C8C8C',
    fontSize: 14,
  },
  errorText: {
    color: '#E50914',
    fontSize: 15,
    textAlign: 'center',
    marginBottom: 14,
  },
  retryBtn: {
    backgroundColor: '#E50914',
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: 4,
  },
  retryText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
});
