import { useDeveloperAccess } from '@/hooks/useDeveloperAccess';
import { isNsfwFilterEnabled } from '@/utils/contentFilter';
import { ShieldOff } from 'lucide-react-native';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

/**
 * Non-interactive indicator shown in the top filter row ONLY when
 * an authenticated developer session is active and NSFW filtering is unlocked.
 */
export function NsfwFilterBadge() {
  const { isDeveloper } = useDeveloperAccess();
  if (!isDeveloper || isNsfwFilterEnabled()) return null;

  return (
    <View style={styles.badge} accessibilityLabel="NSFW Filter disabled">
      <ShieldOff size={12.5} color="#FCA5A5" strokeWidth={2.4} />
      <Text style={styles.text}>NSFW Filter: Off</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: 'rgba(229, 9, 20, 0.5)',
    backgroundColor: 'rgba(56, 14, 18, 0.78)',
  },
  text: {
    color: '#FECACA',
    fontSize: 12,
    fontWeight: '600',
  },
});
