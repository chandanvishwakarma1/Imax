import {
  NSFW_ANIME_CATEGORIES,
  NSFW_HOME_CATEGORIES,
  NSFW_KDRAMA_CATEGORIES,
  NsfwTabScope,
} from '@/constants/nsfwCatalog';
import { Check, Flame, Search, X } from 'lucide-react-native';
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
const CARD_WIDTH = Math.floor((width - GRID_PADDING * 2 - CARD_GAP) / 2);

export interface NsfwCategoryOption {
  id: string;
  label: string;
}

export function getNsfwQuickCategories(scope: NsfwTabScope): NsfwCategoryOption[] {
  if (scope === 'anime') {
    return [
      { id: 'all', label: 'All' },
      { id: 'hentai', label: 'Hentai' },
      { id: 'ecchi', label: 'Ecchi' },
      { id: 'yuri-hentai', label: 'Yuri' },
      { id: 'yaoi-hentai', label: 'Yaoi' },
      { id: 'uncensored-hentai', label: 'Uncensored' },
    ];
  }
  if (scope === 'kdrama') {
    return [
      { id: 'all', label: 'All' },
      { id: 'steamy-kdramas', label: 'Steamy' },
      { id: 'korean-erotic-films', label: 'Korean Erotic' },
      { id: 'ko-forbidden-affairs', label: 'Forbidden Affairs' },
      { id: 'ko-erotic-thrillers', label: 'Thrillers' },
      { id: 'intimate-korean-cinema', label: '19+ Cinema' },
    ];
  }
  return [
    { id: 'all', label: 'All' },
    { id: 'after-hours', label: 'After Hours' },
    { id: 'steamy-romance', label: 'Steamy Romance' },
    { id: 'erotic-thrillers', label: 'Erotic Thrillers' },
    { id: 'uncensored-cinema', label: 'Uncensored' },
    { id: '18plus', label: '18+' },
  ];
}

export const NSFW_QUICK_CATEGORIES: NsfwCategoryOption[] = getNsfwQuickCategories('all');

const HOME_MODAL_LIST: NsfwCategoryOption[] = [
  { id: 'all', label: 'All NSFW' },
  { id: 'sex', label: 'Sex & Erotic' },
  ...NSFW_HOME_CATEGORIES.slice(0, 15).map((c) => ({ id: c.id, label: c.label })),
];

const ANIME_BASE_GENRE_LIST: NsfwCategoryOption[] = NSFW_ANIME_CATEGORIES.filter(
  (c) => c.group === 'anime-base-genre'
).map((c) => ({ id: c.id, label: c.label }));

const ANIME_GENRE_LIST: NsfwCategoryOption[] = NSFW_ANIME_CATEGORIES.filter(
  (c) => c.group === 'anime-genre'
).map((c) => ({ id: c.id, label: c.label }));

const ANIME_THEME_LIST: NsfwCategoryOption[] = NSFW_ANIME_CATEGORIES.filter(
  (c) => c.group === 'anime-theme'
).map((c) => ({ id: c.id, label: c.label }));

const ANIME_FANTASY_LIST: NsfwCategoryOption[] = NSFW_ANIME_CATEGORIES.filter(
  (c) => c.group === 'anime-fantasy'
).map((c) => ({ id: c.id, label: c.label }));

const KDRAMA_MODAL_LIST: NsfwCategoryOption[] = NSFW_KDRAMA_CATEGORIES.slice(0, 14).map((c) => ({
  id: c.id,
  label: c.label,
}));

const SECTIONS_BY_SCOPE: Record<
  NsfwTabScope,
  { heading: string; items: NsfwCategoryOption[] }[]
> = {
  all: [{ heading: 'Home & Global Adult', items: HOME_MODAL_LIST }],
  anime: [
    { heading: 'All Adult Anime', items: [{ id: 'all', label: 'All NSFW Anime' }] },
    { heading: 'Anime Genre', items: ANIME_BASE_GENRE_LIST },
    { heading: 'Anime Adult Genres', items: ANIME_GENRE_LIST },
    { heading: 'Anime Relationship Themes', items: ANIME_THEME_LIST },
    { heading: 'Anime Fantasy & Settings', items: ANIME_FANTASY_LIST },
  ],
  kdrama: [
    { heading: 'All Korean 19+', items: [{ id: 'all', label: 'All Mature K-Drama' }] },
    { heading: 'K-Drama & Korean 19+', items: KDRAMA_MODAL_LIST },
  ],
};

interface NsfwCategoryModalProps {
  visible: boolean;
  scope: NsfwTabScope;
  selectedId: string;
  onSelect: (category: NsfwCategoryOption) => void;
  onClose: () => void;
}

export function NsfwCategoryModal({
  visible,
  scope,
  selectedId,
  onSelect,
  onClose,
}: NsfwCategoryModalProps) {
  const insets = useSafeAreaInsets();
  const [filterText, setFilterText] = useState('');

  const filteredSections = useMemo(() => {
    const scopeSections = SECTIONS_BY_SCOPE[scope] ?? SECTIONS_BY_SCOPE.all;
    const q = filterText.trim().toLowerCase();
    if (!q) return scopeSections;
    return scopeSections
      .map((sec) => ({
        heading: sec.heading,
        items: sec.items.filter((c) => c.label.toLowerCase().includes(q)),
      }))
      .filter((sec) => sec.items.length > 0);
  }, [filterText, scope]);

  const handleChoose = (category: NsfwCategoryOption) => {
    onSelect(category);
    setFilterText('');
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.backdrop, { paddingTop: insets.top + 12 }]}>
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>NSFW Categories</Text>
            <Text style={styles.subtitle}>Browse adult genres, themes &amp; editions</Text>
          </View>
          <Pressable
            onPress={() => {
              setFilterText('');
              onClose();
            }}
            hitSlop={10}
            style={styles.topCloseBtn}
          >
            <X size={20} color="#FFFFFF" />
          </Pressable>
        </View>

        <View style={styles.searchWrap}>
          <Search size={16} color="#8C8C8C" />
          <TextInput
            value={filterText}
            onChangeText={setFilterText}
            placeholder="Search sex, hentai, ecchi, 18+, yuri..."
            placeholderTextColor="#737373"
            style={styles.searchInput}
            autoCorrect={false}
          />
          {filterText.length > 0 && (
            <Pressable onPress={() => setFilterText('')} hitSlop={8}>
              <X size={15} color="#8C8C8C" />
            </Pressable>
          )}
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 96 }]}
        >
          {filteredSections.map((sec) => (
            <View key={sec.heading} style={styles.sectionBlock}>
              <Text style={styles.sectionHeading}>{sec.heading}</Text>
              <View style={styles.grid}>
                {sec.items.map((item) => {
                  const active = selectedId === item.id;
                  return (
                    <Pressable
                      key={`${sec.heading}-${item.id}`}
                      onPress={() => handleChoose(item)}
                      style={({ pressed }) => [
                        styles.card,
                        active && styles.cardActive,
                        pressed && { opacity: 0.78 },
                      ]}
                    >
                      <View style={styles.cardLeft}>
                        <Flame size={14} color={active ? '#000000' : '#FCA5A5'} />
                        <Text
                          style={[styles.cardText, active && styles.cardTextActive]}
                          numberOfLines={1}
                        >
                          {item.label}
                        </Text>
                      </View>
                      {active && <Check size={15} color="#000000" strokeWidth={2.5} />}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))}
        </ScrollView>

        <View style={[styles.closeWrap, { bottom: insets.bottom + 24 }]}>
          <Pressable
            onPress={() => {
              setFilterText('');
              onClose();
            }}
            style={({ pressed }) => [styles.closeBtn, pressed && { opacity: 0.85 }]}
            accessibilityRole="button"
            accessibilityLabel="Close NSFW categories"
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
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.7,
    marginBottom: 10,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: CARD_GAP,
  },
  card: {
    width: CARD_WIDTH,
    minHeight: 46,
    borderRadius: 8,
    backgroundColor: '#161616',
    borderWidth: 1,
    borderColor: '#292929',
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  cardActive: {
    backgroundColor: '#FFFFFF',
    borderColor: '#FFFFFF',
  },
  cardLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  cardText: {
    color: '#E5E5E5',
    fontSize: 13.5,
    fontWeight: '600',
    flexShrink: 1,
  },
  cardTextActive: {
    color: '#000000',
    fontWeight: '700',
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
    elevation: 6,
  },
});
