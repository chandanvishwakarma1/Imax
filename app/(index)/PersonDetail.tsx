import { PersonCreditItem, getImageUrl } from '@/api/getProviders';
import { usePersonCredits, usePersonDetails } from '@/hooks/useProviders';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Calendar, MapPin, Search, User } from 'lucide-react-native';
import React, { useCallback, useMemo, useState } from 'react';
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
const CARD_WIDTH = Math.floor((width - GRID_PADDING * 2 - GRID_GAP * 2) / 3);
const CARD_HEIGHT = Math.round(CARD_WIDTH * 1.5);

type CreditFilter = 'all' | 'movie' | 'tv';

const CreditCard = React.memo(function CreditCard({
  item,
  onPress,
}: {
  item: PersonCreditItem;
  onPress: (item: PersonCreditItem) => void;
}) {
  const posterUri = getImageUrl(item.poster_path, 'w342');
  const title = item.media_type === 'movie' ? item.title : item.name || item.title;

  return (
    <Pressable
      onPress={() => onPress(item)}
      style={({ pressed }) => [styles.creditCard, pressed && { opacity: 0.8 }]}
    >
      <View style={styles.posterBox}>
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
      </View>
      <Text style={styles.creditTitle} numberOfLines={1}>
        {title}
      </Text>
      {!!item.creditRole && (
        <Text style={styles.creditRole} numberOfLines={1}>
          as {item.creditRole}
        </Text>
      )}
    </Pressable>
  );
});

export default function PersonDetail() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams();

  const personId = params.personId ? parseInt(params.personId as string, 10) : 0;
  const fallbackName = (params.name as string) || 'Cast Member';
  const fallbackProfile = (params.profilePath as string) || '';
  const initialCharacter = (params.character as string) || '';

  const [filter, setFilter] = useState<CreditFilter>('all');
  const [bioExpanded, setBioExpanded] = useState(false);

  const { data: person, isLoading: personLoading } = usePersonDetails(personId);
  const { data: credits = [], isLoading: creditsLoading } = usePersonCredits(personId);

  const movieCount = useMemo(
    () => credits.filter((c) => c.media_type === 'movie').length,
    [credits]
  );
  const tvCount = useMemo(
    () => credits.filter((c) => c.media_type === 'tv').length,
    [credits]
  );

  const filteredCredits = useMemo(() => {
    if (filter === 'all') return credits;
    return credits.filter((c) => c.media_type === filter);
  }, [credits, filter]);

  const handleOpenContent = useCallback(
    (item: PersonCreditItem) => {
      router.push({
        pathname: '/ContentDetail',
        params: { content: JSON.stringify(item) },
      });
    },
    [router]
  );

  const profileUri = getImageUrl(person?.profile_path ?? fallbackProfile, 'w500');
  const displayName = person?.name || fallbackName;

  const HeaderComponent = useMemo(
    () => (
      <View style={styles.headerContent}>
        <LinearGradient
          colors={['#2E090E', '#111111', '#000000']}
          locations={[0, 0.55, 1]}
          style={[styles.heroGradient, { paddingTop: insets.top + 54 }]}
        >
          <View style={styles.profileRow}>
            <View style={styles.avatarWrap}>
              {profileUri ? (
                <Image
                  source={{ uri: profileUri }}
                  style={styles.avatarImage}
                  contentFit="cover"
                  contentPosition="top"
                  transition={150}
                  cachePolicy="memory-disk"
                />
              ) : (
                <View style={styles.avatarFallback}>
                  <User size={40} color="#737373" />
                </View>
              )}
            </View>

            <View style={styles.profileInfo}>
              <Text style={styles.personName}>{displayName}</Text>
              <Text style={styles.department}>
                {person?.known_for_department || 'Acting'}
              </Text>
              {!!initialCharacter && (
                <Text style={styles.roleTag} numberOfLines={2}>
                  Role: {initialCharacter}
                </Text>
              )}
              <View style={styles.statsRow}>
                <View style={styles.statBadge}>
                  <Text style={styles.statText}>{movieCount} Movies</Text>
                </View>
                <View style={styles.statBadge}>
                  <Text style={styles.statText}>{tvCount} Shows</Text>
                </View>
              </View>
            </View>
          </View>

          {(person?.birthday || person?.place_of_birth) && (
            <View style={styles.metaFacts}>
              {!!person?.birthday && (
                <View style={styles.factItem}>
                  <Calendar size={13} color="#A3A3A3" />
                  <Text style={styles.factText}>Born {person.birthday}</Text>
                </View>
              )}
              {!!person?.place_of_birth && (
                <View style={styles.factItem}>
                  <MapPin size={13} color="#A3A3A3" />
                  <Text style={styles.factText} numberOfLines={1}>
                    {person.place_of_birth}
                  </Text>
                </View>
              )}
            </View>
          )}
        </LinearGradient>

        <View style={styles.bodyPadding}>
          {personLoading && !person ? (
            <ActivityIndicator size="small" color="#84CC16" style={{ marginVertical: 12 }} />
          ) : person?.biography ? (
            <Pressable onPress={() => setBioExpanded((prev) => !prev)} style={styles.bioBlock}>
              <Text style={styles.sectionLabel}>Biography</Text>
              <Text style={styles.bioText} numberOfLines={bioExpanded ? undefined : 4}>
                {person.biography}
              </Text>
              <Text style={styles.bioToggle}>{bioExpanded ? 'Show less' : 'Read more'}</Text>
            </Pressable>
          ) : null}

          <View style={styles.filmographyHeader}>
            <Text style={styles.sectionLabel}>Movies & TV Shows</Text>
            <View style={styles.filterPills}>
              {(
                [
                  { key: 'all', label: `All (${credits.length})` },
                  { key: 'movie', label: `Movies (${movieCount})` },
                  { key: 'tv', label: `Shows (${tvCount})` },
                ] as { key: CreditFilter; label: string }[]
              ).map((tab) => {
                const active = filter === tab.key;
                return (
                  <Pressable
                    key={tab.key}
                    onPress={() => setFilter(tab.key)}
                    style={[styles.pill, active && styles.pillActive]}
                  >
                    <Text style={[styles.pillText, active && styles.pillTextActive]}>
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
      </View>
    ),
    [
      insets.top,
      profileUri,
      displayName,
      person,
      personLoading,
      initialCharacter,
      movieCount,
      tvCount,
      bioExpanded,
      credits.length,
      filter,
    ]
  );

  return (
    <View style={styles.container}>
      {/* Floating top navigation */}
      <View style={[styles.topNav, { top: insets.top + 8 }]}>
        <Pressable onPress={() => router.back()} style={styles.navBtn} hitSlop={8}>
          <ArrowLeft size={21} color="#FFFFFF" />
        </Pressable>
        <Pressable
          onPress={() => router.navigate('/(tabs)/search')}
          style={styles.navBtn}
          hitSlop={8}
        >
          <Search size={20} color="#FFFFFF" />
        </Pressable>
      </View>

      <FlatList
        data={filteredCredits}
        numColumns={3}
        keyExtractor={(item) => `person-credit-${item.media_type}-${item.id}`}
        renderItem={({ item }) => <CreditCard item={item} onPress={handleOpenContent} />}
        ListHeaderComponent={HeaderComponent}
        columnWrapperStyle={styles.columnWrap}
        contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 28 }]}
        showsVerticalScrollIndicator={false}
        removeClippedSubviews
        ListEmptyComponent={
          creditsLoading ? (
            <View style={styles.loaderBox}>
              <ActivityIndicator size="large" color="#84CC16" />
            </View>
          ) : (
            <Text style={styles.emptyText}>No movies or TV shows found.</Text>
          )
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
  topNav: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  navBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0,0,0,0.58)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerContent: {
    marginBottom: 8,
  },
  heroGradient: {
    paddingHorizontal: 14,
    paddingBottom: 16,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  avatarWrap: {
    width: 106,
    height: 136,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#1C1C1C',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarFallback: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#181818',
  },
  profileInfo: {
    flex: 1,
  },
  personName: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  department: {
    color: '#84CC16',
    fontSize: 13,
    fontWeight: '700',
    marginTop: 4,
  },
  roleTag: {
    color: '#D4D4D4',
    fontSize: 12.5,
    marginTop: 4,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  statBadge: {
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 4,
  },
  statText: {
    color: '#E5E5E5',
    fontSize: 11.5,
    fontWeight: '600',
  },
  metaFacts: {
    marginTop: 14,
    gap: 6,
  },
  factItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  factText: {
    color: '#A3A3A3',
    fontSize: 12.5,
    flex: 1,
  },
  bodyPadding: {
    paddingHorizontal: 14,
  },
  bioBlock: {
    marginBottom: 18,
  },
  sectionLabel: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 8,
  },
  bioText: {
    color: '#D4D4D4',
    fontSize: 13.5,
    lineHeight: 20,
  },
  bioToggle: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
    marginTop: 6,
  },
  filmographyHeader: {
    marginBottom: 8,
  },
  filterPills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#1E1E1E',
  },
  pillActive: {
    backgroundColor: '#FFFFFF',
  },
  pillText: {
    color: '#D4D4D4',
    fontSize: 12.5,
    fontWeight: '600',
  },
  pillTextActive: {
    color: '#000000',
  },
  listContent: {
    paddingBottom: 28,
  },
  columnWrap: {
    paddingHorizontal: GRID_PADDING,
    gap: GRID_GAP,
    marginBottom: 14,
  },
  creditCard: {
    width: CARD_WIDTH,
  },
  posterBox: {
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#1C1C1C',
  },
  poster: {
    width: '100%',
    height: '100%',
  },
  posterFallback: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 8,
    backgroundColor: '#1F1F1F',
  },
  fallbackTitle: {
    color: '#A3A3A3',
    fontSize: 11.5,
    fontWeight: '600',
    textAlign: 'center',
  },
  creditTitle: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 6,
  },
  creditRole: {
    color: '#8C8C8C',
    fontSize: 11,
    marginTop: 1,
  },
  loaderBox: {
    paddingVertical: 40,
    alignItems: 'center',
  },
  emptyText: {
    color: '#8C8C8C',
    fontSize: 14,
    textAlign: 'center',
    paddingVertical: 32,
  },
});
