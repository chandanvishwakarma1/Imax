import { useDeveloperAccess } from '@/hooks/useDeveloperAccess';
import { isNsfwFilterEnabled } from '@/utils/contentFilter';
import { Flame } from 'lucide-react-native';
import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

/**
 * Developer-only interactive filter pill shown in the top filter row ONLY when
 * an authenticated developer session is active (`NSFW Filter` unlocked).
 * Tapping toggles dedicated NSFW-only discovery across tabs.
 */
export function NsfwFilterBadge() {
  const { isDeveloper, nsfwOnly, toggleNsfwOnly } = useDeveloperAccess();
  if (!isDeveloper || isNsfwFilterEnabled()) return null;

  return (
    <Pressable
      onPress={toggleNsfwOnly}
      accessibilityRole="button"
      accessibilityLabel={nsfwOnly ? 'Disable NSFW only filter' : 'Show NSFW only content'}
      style={({ pressed }) => [
        styles.pill,
        nsfwOnly && styles.pillActive,
        pressed && { opacity: 0.8 },
      ]}
    >
      <Flame size={12.5} color={nsfwOnly ? '#000000' : '#FCA5A5'} strokeWidth={2.4} />
      <Text style={[styles.text, nsfwOnly && styles.textActive]}>NSFW Only</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.55)',
    backgroundColor: 'rgba(56, 14, 18, 0.78)',
  },
  pillActive: {
    backgroundColor: '#FFFFFF',
    borderColor: '#FFFFFF',
  },
  text: {
    color: '#FECACA',
    fontSize: 12.5,
    fontWeight: '600',
  },
  textActive: {
    color: '#000000',
    fontWeight: '700',
  },
});
