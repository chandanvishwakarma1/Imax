import { GENRES } from '@/constants/Genres';
import { Cat, Check, Film, Heart, Home, Search, X } from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import {
  Dimensions,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const { width } = Dimensions.get('window');
const CARD_GAP = 10;
const GRID_PADDING = 16;
const GENRE_CARD_WIDTH = Math.floor((width - GRID_PADDING * 2 - CARD_GAP) / 2);

export interface CategoryOption {
  id: string;
  label: string;
  genreId?: number;
  tmdbKeywords?: string;
  anilistGenre?: string;
  anilistTag?: string;
  isSports?: boolean;
  isAnime?: boolean;
  isKDrama?: boolean;
}

export const QUICK_CATEGORIES: CategoryOption[] = [
  { id: 'home', label: 'All Home' },
  { id: 'kdrama', label: 'K-Drama', isKDrama: true },
  { id: 'anime', label: 'Anime', isAnime: true },
];

export const GENRE_CATEGORIES: CategoryOption[] = GENRES.map((g) => ({
  id: `genre-${g.name.toLowerCase()}`,
  label: g.name,
  genreId: g.id,
  isSports: g.isSports,
}));

export const HOME_CATEGORIES: CategoryOption[] = [...QUICK_CATEGORIES, ...GENRE_CATEGORIES];

export const KDRAMA_QUICK_CATEGORIES: CategoryOption[] = [
  { id: 'kdrama-all', label: 'All K-Drama' },
  { id: 'kdrama-films', label: 'Korean Films' },
];

export const KDRAMA_GENRE_CATEGORIES: CategoryOption[] = [
  { id: 'kdrama-genre-action', label: 'Action & Adventure', genreId: 10759 },
  { id: 'kdrama-genre-comedy', label: 'Comedy', genreId: 35 },
  { id: 'kdrama-genre-crime', label: 'Crime', genreId: 80 },
  { id: 'kdrama-genre-drama', label: 'Drama', genreId: 18 },
  { id: 'kdrama-genre-family', label: 'Family', genreId: 10751 },
  { id: 'kdrama-genre-history', label: 'History', genreId: 36 },
  { id: 'kdrama-genre-horror', label: 'Horror', genreId: 27 },
  { id: 'kdrama-genre-mystery', label: 'Mystery', genreId: 9648 },
  { id: 'kdrama-genre-romance', label: 'Romance', genreId: 10749 },
  { id: 'kdrama-genre-scifi', label: 'Sci-Fi & Fantasy', genreId: 10765 },
  { id: 'kdrama-genre-thriller', label: 'Thriller', genreId: 53 },
  { id: 'kdrama-genre-war-politics', label: 'War & Politics', genreId: 10768 },
  { id: 'kdrama-genre-documentary', label: 'Documentary', genreId: 99 },
  { id: 'kdrama-genre-music', label: 'Music', genreId: 10402 },

  // Verified SFW K-Drama Thematic Filters (TMDB Korean keywords)
  { id: 'kdrama-kw-revenge', label: 'Revenge', tmdbKeywords: '9748' },
  { id: 'kdrama-kw-love-triangle', label: 'Love Triangle', tmdbKeywords: '128' },
  { id: 'kdrama-kw-high-school', label: 'High School', tmdbKeywords: '6270' },
  { id: 'kdrama-kw-supernatural', label: 'Supernatural', tmdbKeywords: '6152' },
  { id: 'kdrama-kw-time-travel', label: 'Time Travel', tmdbKeywords: '4379' },
  { id: 'kdrama-kw-murder', label: 'Murder', tmdbKeywords: '9826' },
  { id: 'kdrama-kw-detective', label: 'Detective', tmdbKeywords: '703' },
  { id: 'kdrama-kw-corruption', label: 'Corruption', tmdbKeywords: '417' },
  { id: 'kdrama-kw-politics', label: 'Politics', tmdbKeywords: '6078' },
  { id: 'kdrama-kw-lawyer', label: 'Lawyer / Legal', tmdbKeywords: '10909' },
  { id: 'kdrama-kw-serial-killer', label: 'Serial Killer', tmdbKeywords: '10714' },
  { id: 'kdrama-kw-workplace', label: 'Workplace / Office', tmdbKeywords: '6282|1438' },
  { id: 'kdrama-kw-medical', label: 'Medical / Hospital', tmdbKeywords: '258786|11612' },
  { id: 'kdrama-kw-marriage', label: 'Marriage', tmdbKeywords: '6038' },
  { id: 'kdrama-kw-survival', label: 'Survival', tmdbKeywords: '10349' },
  { id: 'kdrama-kw-divorce', label: 'Divorce', tmdbKeywords: '15160' },
  { id: 'kdrama-kw-mafia', label: 'Gangster / Mafia', tmdbKeywords: '3149|10391' },
  { id: 'kdrama-kw-tragedy', label: 'Tragedy', tmdbKeywords: '10614' },
  { id: 'kdrama-kw-conspiracy', label: 'Conspiracy', tmdbKeywords: '10410' },
  { id: 'kdrama-kw-psych-thriller', label: 'Psychological Thriller', tmdbKeywords: '12565' },
  { id: 'kdrama-kw-military', label: 'Military / War', tmdbKeywords: '162365|273967' },
  { id: 'kdrama-kw-gore-violence', label: 'Gore / Violence', tmdbKeywords: '10292|312898' },
  { id: 'kdrama-kw-college', label: 'College / University', tmdbKeywords: '3616' },
  { id: 'kdrama-kw-zombie', label: 'Zombie', tmdbKeywords: '12377' },
  { id: 'kdrama-kw-dystopian', label: 'Dystopian', tmdbKeywords: '4565' },
];

export const KDRAMA_CATEGORIES: CategoryOption[] = [
  ...KDRAMA_QUICK_CATEGORIES,
  ...KDRAMA_GENRE_CATEGORIES,
];

export const ANIME_QUICK_CATEGORIES: CategoryOption[] = [
  { id: 'anime-all', label: 'All Anime' },
  { id: 'anime-films', label: 'Anime Films' },
];

export const ANIME_GENRE_CATEGORIES: CategoryOption[] = [
  // Official AniList SFW Genres (excluding Hentai / Ecchi)
  { id: 'anime-sfw-action', label: 'Action', anilistGenre: 'Action' },
  { id: 'anime-sfw-adventure', label: 'Adventure', anilistGenre: 'Adventure' },
  { id: 'anime-sfw-comedy', label: 'Comedy', anilistGenre: 'Comedy' },
  { id: 'anime-sfw-drama', label: 'Drama', anilistGenre: 'Drama' },
  { id: 'anime-sfw-fantasy', label: 'Fantasy', anilistGenre: 'Fantasy' },
  { id: 'anime-sfw-horror', label: 'Horror', anilistGenre: 'Horror' },
  { id: 'anime-sfw-mahou-shoujo', label: 'Mahou Shoujo', anilistGenre: 'Mahou Shoujo' },
  { id: 'anime-sfw-mecha', label: 'Mecha', anilistGenre: 'Mecha' },
  { id: 'anime-sfw-music', label: 'Music', anilistGenre: 'Music' },
  { id: 'anime-sfw-mystery', label: 'Mystery', anilistGenre: 'Mystery' },
  { id: 'anime-sfw-psychological', label: 'Psychological', anilistGenre: 'Psychological' },
  { id: 'anime-sfw-romance', label: 'Romance', anilistGenre: 'Romance' },
  { id: 'anime-sfw-scifi', label: 'Sci-Fi', anilistGenre: 'Sci-Fi' },
  { id: 'anime-sfw-slice-of-life', label: 'Slice of Life', anilistGenre: 'Slice of Life' },
  { id: 'anime-sfw-sports', label: 'Sports', anilistGenre: 'Sports' },
  { id: 'anime-sfw-supernatural', label: 'Supernatural', anilistGenre: 'Supernatural' },
  { id: 'anime-sfw-thriller', label: 'Thriller', anilistGenre: 'Thriller' },

  // Mature & Thematic SFW AniList Tags (isAdult: false)
  { id: 'anime-tag-gore', label: 'Gore / Violence', anilistTag: 'Gore' },
  { id: 'anime-tag-revenge', label: 'Revenge', anilistTag: 'Revenge' },
  { id: 'anime-tag-tragedy', label: 'Tragedy', anilistTag: 'Tragedy' },
  { id: 'anime-tag-survival', label: 'Survival', anilistTag: 'Survival' },
  { id: 'anime-tag-crime', label: 'Crime', anilistTag: 'Crime' },
  { id: 'anime-tag-yakuza', label: 'Yakuza', anilistTag: 'Yakuza' },
  { id: 'anime-tag-mafia', label: 'Mafia', anilistTag: 'Mafia' },
  { id: 'anime-tag-delinquents', label: 'Delinquents', anilistTag: 'Delinquents' },
  { id: 'anime-tag-gambling', label: 'Gambling', anilistTag: 'Gambling' },
  { id: 'anime-tag-noir', label: 'Noir', anilistTag: 'Noir' },
  { id: 'anime-tag-anti-hero', label: 'Anti-Hero', anilistTag: 'Anti-Hero' },
  { id: 'anime-tag-body-horror', label: 'Body Horror', anilistTag: 'Body Horror' },
  { id: 'anime-tag-cosmic-horror', label: 'Cosmic Horror', anilistTag: 'Cosmic Horror' },
  { id: 'anime-tag-conspiracy', label: 'Conspiracy', anilistTag: 'Conspiracy' },
  { id: 'anime-tag-cyberpunk', label: 'Cyberpunk', anilistTag: 'Cyberpunk' },
  { id: 'anime-tag-dystopian', label: 'Dystopian', anilistTag: 'Dystopian' },
  { id: 'anime-tag-post-apocalyptic', label: 'Post-Apocalyptic', anilistTag: 'Post-Apocalyptic' },
  { id: 'anime-tag-death-game', label: 'Death Game', anilistTag: 'Death Game' },
  { id: 'anime-tag-philosophy', label: 'Philosophy', anilistTag: 'Philosophy' },
  { id: 'anime-tag-politics', label: 'Politics', anilistTag: 'Politics' },
  { id: 'anime-tag-torture', label: 'Torture', anilistTag: 'Torture' },
  { id: 'anime-tag-urban-fantasy', label: 'Urban Fantasy', anilistTag: 'Urban Fantasy' },
  { id: 'anime-tag-war', label: 'War', anilistTag: 'War' },
  { id: 'anime-tag-military', label: 'Military', anilistTag: 'Military' },
  { id: 'anime-tag-detective', label: 'Detective', anilistTag: 'Detective' },
  { id: 'anime-tag-medicine', label: 'Medical / Medicine', anilistTag: 'Medicine' },
  { id: 'anime-tag-college', label: 'College / University', anilistTag: 'College' },
  { id: 'anime-tag-office', label: 'Workplace / Office', anilistTag: 'Office' },
  { id: 'anime-tag-acting', label: 'Showbiz / Acting', anilistTag: 'Acting' },
  { id: 'anime-tag-idol', label: 'Idol', anilistTag: 'Idol' },
  { id: 'anime-tag-parenthood', label: 'Parenthood / Childcare', anilistTag: 'Parenthood' },
  { id: 'anime-tag-family-life', label: 'Family Life', anilistTag: 'Family Life' },
  { id: 'anime-tag-love-triangle', label: 'Love Triangle', anilistTag: 'Love Triangle' },
  { id: 'anime-tag-age-gap', label: 'Age Gap', anilistTag: 'Age Gap' },
  { id: 'anime-tag-cohabitation', label: 'Cohabitation', anilistTag: 'Cohabitation' },
  { id: 'anime-tag-marriage', label: 'Marriage', anilistTag: 'Marriage' },
  { id: 'anime-tag-arranged-marriage', label: 'Arranged Marriage', anilistTag: 'Arranged Marriage' },
  { id: 'anime-tag-unrequited-love', label: 'Unrequited Love', anilistTag: 'Unrequited Love' },
  { id: 'anime-tag-fake-relationship', label: 'Fake Relationship', anilistTag: 'Fake Relationship' },
  { id: 'anime-tag-josei', label: 'Josei (Adult Women)', anilistTag: 'Josei' },
  { id: 'anime-tag-seinen', label: 'Seinen (Adult Men)', anilistTag: 'Seinen' },
];

export const ANIME_CATEGORIES: CategoryOption[] = [
  ...ANIME_QUICK_CATEGORIES,
  ...ANIME_GENRE_CATEGORIES,
];

interface CategoryModalProps {
  visible: boolean;
  selectedId: string;
  scope?: 'home' | 'kdrama' | 'anime';
  onSelect: (category: CategoryOption) => void;
  onClose: () => void;
}

export function CategoryModal({
  visible,
  selectedId,
  scope = 'home',
  onSelect,
  onClose,
}: CategoryModalProps) {
  const insets = useSafeAreaInsets();
  const [filterText, setFilterText] = useState('');

  const quickList =
    scope === 'kdrama'
      ? KDRAMA_QUICK_CATEGORIES
      : scope === 'anime'
        ? ANIME_QUICK_CATEGORIES
        : QUICK_CATEGORIES;

  const genreList = useMemo(
    () =>
      scope === 'kdrama'
        ? KDRAMA_GENRE_CATEGORIES
        : scope === 'anime'
          ? ANIME_GENRE_CATEGORIES
          : GENRE_CATEGORIES,
    [scope]
  );

  const filteredGenres = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return genreList;
    return genreList.filter((c) => c.label.toLowerCase().includes(q));
  }, [filterText, genreList]);

  const handleChoose = (category: CategoryOption) => {
    onSelect(category);
    setFilterText('');
    onClose();
  };

  const renderQuickIcon = (id: string, active: boolean) => {
    const color = active ? '#000000' : '#E5E5E5';
    switch (id) {
      case 'home':
        return <Home size={15} color={color} />;
      case 'kdrama':
      case 'kdrama-all':
        return <Heart size={15} color={color} />;
      case 'anime':
      case 'anime-all':
        return <Cat size={15} color={color} />;
      case 'kdrama-films':
      case 'anime-films':
        return <Film size={15} color={color} />;
      default:
        return null;
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={[styles.header, { paddingTop: insets.top + 16 }]}>
          <View>
            <Text style={styles.title}>Browse Categories</Text>
            <Text style={styles.subtitle}>Pick a collection or genre</Text>
          </View>
          <Pressable
            onPress={() => {
              setFilterText('');
              onClose();
            }}
            style={styles.topCloseBtn}
            hitSlop={10}
          >
            <X size={20} color="#FFFFFF" />
          </Pressable>
        </View>

        <View style={styles.searchWrap}>
          <Search size={16} color="#8C8C8C" />
          <TextInput
            value={filterText}
            onChangeText={setFilterText}
            placeholder="Filter genres..."
            placeholderTextColor="#737373"
            style={styles.searchInput}
          />
          {filterText.length > 0 && (
            <Pressable onPress={() => setFilterText('')} hitSlop={8}>
              <X size={16} color="#8C8C8C" />
            </Pressable>
          )}
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: insets.bottom + 100 },
          ]}
        >
          {!filterText.trim() && (
            <View style={styles.sectionBlock}>
              <Text style={styles.sectionHeading}>Quick Collections</Text>
              <View style={styles.quickGrid}>
                {quickList.map((category) => {
                  const active = category.id === selectedId;
                  return (
                    <Pressable
                      key={category.id}
                      onPress={() => handleChoose(category)}
                      style={({ pressed }) => [
                        styles.quickPill,
                        active && styles.quickPillActive,
                        pressed && { opacity: 0.8 },
                      ]}
                    >
                      {renderQuickIcon(category.id, active)}
                      <Text
                        style={[styles.quickPillText, active && styles.quickPillTextActive]}
                      >
                        {category.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          )}

          <View style={styles.sectionBlock}>
            <Text style={styles.sectionHeading}>Genres</Text>
            <View style={styles.genreGrid}>
              {filteredGenres.map((category) => {
                const active = category.id === selectedId;
                return (
                  <Pressable
                    key={category.id}
                    onPress={() => handleChoose(category)}
                    style={({ pressed }) => [
                      styles.genreCard,
                      active && styles.genreCardActive,
                      pressed && { opacity: 0.82 },
                    ]}
                  >
                    <View style={styles.genreDotWrap}>
                      <View style={[styles.genreDot, active && styles.genreDotActive]} />
                      <Text
                        style={[styles.genreText, active && styles.genreTextActive]}
                        numberOfLines={1}
                      >
                        {category.label}
                      </Text>
                    </View>
                    {active && <Check size={16} color="#84CC16" strokeWidth={2.8} />}
                  </Pressable>
                );
              })}
            </View>

            {filteredGenres.length === 0 && (
              <Text style={styles.emptyText}>No matching genres found.</Text>
            )}
          </View>
        </ScrollView>

        <View style={[styles.closeWrap, { bottom: insets.bottom + 24 }]}>
          <Pressable
            onPress={() => {
              setFilterText('');
              onClose();
            }}
            style={({ pressed }) => [styles.closeBtn, pressed && { opacity: 0.85 }]}
            accessibilityRole="button"
            accessibilityLabel="Close categories"
          >
            <X size={25} color="#000000" strokeWidth={2.4} />
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(6, 6, 6, 0.96)',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: GRID_PADDING,
    paddingBottom: 14,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  subtitle: {
    color: '#8C8C8C',
    fontSize: 13,
    marginTop: 2,
  },
  topCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#1E1E1E',
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchWrap: {
    marginHorizontal: GRID_PADDING,
    marginBottom: 16,
    height: 40,
    borderRadius: 8,
    backgroundColor: '#1A1A1A',
    borderWidth: 1,
    borderColor: '#2B2B2B',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 14,
    paddingVertical: 0,
  },
  scrollContent: {
    paddingHorizontal: GRID_PADDING,
  },
  sectionBlock: {
    marginBottom: 22,
  },
  sectionHeading: {
    color: '#A3A3A3',
    fontSize: 12.5,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 10,
  },
  quickGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  quickPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#181818',
    borderWidth: 1,
    borderColor: '#2C2C2C',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 20,
    gap: 7,
  },
  quickPillActive: {
    backgroundColor: '#FFFFFF',
    borderColor: '#FFFFFF',
  },
  quickPillText: {
    color: '#E5E5E5',
    fontSize: 13.5,
    fontWeight: '600',
  },
  quickPillTextActive: {
    color: '#000000',
    fontWeight: '700',
  },
  genreGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: CARD_GAP,
  },
  genreCard: {
    width: GENRE_CARD_WIDTH,
    height: 48,
    borderRadius: 8,
    backgroundColor: '#151515',
    borderWidth: 1,
    borderColor: '#262626',
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  genreCardActive: {
    backgroundColor: '#1F1113',
    borderColor: '#65A30D',
  },
  genreDotWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  genreDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#525252',
  },
  genreDotActive: {
    backgroundColor: '#65A30D',
  },
  genreText: {
    color: '#E5E5E5',
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
  },
  genreTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  emptyText: {
    color: '#737373',
    fontSize: 14,
    textAlign: 'center',
    paddingVertical: 24,
  },
  closeWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  closeBtn: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
});
