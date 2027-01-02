import { useEffect, useRef } from 'react';
import { DeviceEventEmitter } from 'react-native';

/**
 * Returns a ref to attach to a tab screen's main FlatList or ScrollView.
 * Re-tapping the active tab in the floating tab bar smoothly scrolls it back to the top.
 */
export function useTabScrollToTop<T>(tabRouteName: string) {
  const scrollRef = useRef<T | null>(null);

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(
      'imax:tabScrollToTop',
      (targetRoute: string) => {
        if (targetRoute !== tabRouteName || !scrollRef.current) return;
        const target = scrollRef.current as unknown as {
          scrollToOffset?: (params: { offset: number; animated?: boolean }) => void;
          scrollTo?: (params: { y?: number; animated?: boolean }) => void;
        };
        if (typeof target.scrollToOffset === 'function') {
          target.scrollToOffset({ offset: 0, animated: true });
        } else if (typeof target.scrollTo === 'function') {
          target.scrollTo({ y: 0, animated: true });
        }
      }
    );
    return () => sub.remove();
  }, [tabRouteName]);

  return scrollRef;
}
