import { NsfwTabScope } from '@/constants/nsfwCatalog';
import { ChevronDown } from 'lucide-react-native';
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import {
  getNsfwQuickCategories,
  NsfwCategoryModal,
  NsfwCategoryOption,
} from './NsfwCategoryModal';
import { NsfwFilterBadge } from './NsfwFilterBadge';

interface NsfwFilterBarProps {
  scope: NsfwTabScope;
  selectedCategory: NsfwCategoryOption;
  onSelectCategory: (category: NsfwCategoryOption) => void;
  modalVisible: boolean;
  onOpenModal: () => void;
  onCloseModal: () => void;
}

/**
 * Replaces the normal tab filter pills when developer NSFW-Only mode is active.
 * Shows quick pills and categories scoped specifically to the active tab.
 */
export function NsfwFilterBar({
  scope,
  selectedCategory,
  onSelectCategory,
  modalVisible,
  onOpenModal,
  onCloseModal,
}: NsfwFilterBarProps) {
  const quickCategories = getNsfwQuickCategories(scope);
  const isCustomCategory =
    selectedCategory.id !== 'all' &&
    !quickCategories.some((q) => q.id === selectedCategory.id);

  return (
    <>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterPillsRow}
      >
        <NsfwFilterBadge />

        {quickCategories.map((cat) => {
          const active = selectedCategory.id === cat.id;
          return (
            <Pressable
              key={cat.id}
              onPress={() => onSelectCategory(cat)}
              style={[styles.pill, active && styles.pillActive]}
            >
              <Text style={[styles.pillText, active && styles.pillTextActive]}>
                {cat.label}
              </Text>
            </Pressable>
          );
        })}

        <Pressable
          onPress={onOpenModal}
          style={[styles.pill, styles.categoryPill, isCustomCategory && styles.pillActive]}
        >
          <Text style={[styles.pillText, isCustomCategory && styles.pillTextActive]}>
            {isCustomCategory ? selectedCategory.label : 'Categories'}
          </Text>
          <ChevronDown size={14} color={isCustomCategory ? '#000000' : '#E5E5E5'} />
        </Pressable>
      </ScrollView>

      <NsfwCategoryModal
        visible={modalVisible}
        scope={scope}
        selectedId={selectedCategory.id}
        onSelect={onSelectCategory}
        onClose={onCloseModal}
      />
    </>
  );
}

const styles = StyleSheet.create({
  filterPillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  pill: {
    height: 30,
    paddingHorizontal: 13,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.34)',
    backgroundColor: 'rgba(18,18,18,0.65)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  pillActive: {
    backgroundColor: '#FFFFFF',
    borderColor: '#FFFFFF',
  },
  pillText: {
    color: '#E5E5E5',
    fontSize: 12.5,
    fontWeight: '600',
  },
  pillTextActive: {
    color: '#000000',
  },
  categoryPill: {
    flexDirection: 'row',
    gap: 4,
    paddingRight: 10,
  },
});
