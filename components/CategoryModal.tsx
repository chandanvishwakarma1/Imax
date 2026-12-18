import { GENRES } from '@/constants/Genres';
import { Check, Flame, Home, Search, Sparkles, X } from 'lucide-react-native';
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

interface CategoryModalProps {
  visible: boolean;
  selectedId: string;
  onSelect: (category: CategoryOption) => void;
  onClose: () => void;
}

export function CategoryModal({
  visible,
  selectedId,
  onSelect,
  onClose,
}: CategoryModalProps) {
  const insets = useSafeAreaInsets();
  const [filterText, setFilterText] = useState('');

  const filteredGenres = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return GENRE_CATEGORIES;
    return GENRE_CATEGORIES.filter((c) => c.label.toLowerCase().includes(q));
  }, [filterText]);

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
        return <Flame size={15} color={color} />;
      case 'anime':
        return <Sparkles size={15} color={color} />;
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
                {QUICK_CATEGORIES.map((category) => {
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
                    {active && <Check size={16} color="#E50914" strokeWidth={2.8} />}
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
    borderColor: '#E50914',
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
    backgroundColor: '#E50914',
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
