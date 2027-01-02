import { CuteAvatar } from '@/components/CuteAvatar';
import { useDownloadManager } from '@/hooks/useDownloadManager';
import { useLibrary } from '@/hooks/useLibrary';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { Tabs } from 'expo-router';
import { Cat, Heart, Home, Search } from 'lucide-react-native';
import type { ComponentProps } from 'react';
import { useEffect, useState } from 'react';
import { DeviceEventEmitter, LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  interpolate,
  SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

type ExpoTabBarProps = Parameters<
  NonNullable<ComponentProps<typeof Tabs>['tabBar']>
>[0];

const CAPSULE_PAD = 5;

interface AnimatedTabItemProps {
  index: number;
  label: string;
  isFocused: boolean;
  accessibilityLabel?: string;
  activeIndexSV: SharedValue<number>;
  renderIcon?: (opts: {
    focused: boolean;
    color: string;
    size: number;
  }) => React.ReactNode;
  onPress: () => void;
  onLongPress: () => void;
}

function AnimatedTabItem({
  index,
  label,
  isFocused,
  accessibilityLabel,
  activeIndexSV,
  renderIcon,
  onPress,
  onLongPress,
}: AnimatedTabItemProps) {
  const activeLayerStyle = useAnimatedStyle(() => {
    const p = interpolate(
      Math.abs(activeIndexSV.value - index),
      [0, 1],
      [1, 0],
      'clamp'
    );
    return { opacity: p };
  });

  const inactiveLayerStyle = useAnimatedStyle(() => {
    const p = interpolate(
      Math.abs(activeIndexSV.value - index),
      [0, 1],
      [1, 0],
      'clamp'
    );
    return { opacity: 1 - p };
  });

  const iconScaleStyle = useAnimatedStyle(() => {
    const p = interpolate(
      Math.abs(activeIndexSV.value - index),
      [0, 1],
      [1, 0],
      'clamp'
    );
    return {
      transform: [{ scale: 1 + p * 0.08 }],
    };
  });

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={isFocused ? { selected: true } : {}}
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        styles.tabBtn,
        pressed && { opacity: 0.78, transform: [{ scale: 0.94 }] },
      ]}
    >
      <Animated.View style={[styles.iconSlot, iconScaleStyle]}>
        <Animated.View style={[styles.iconLayer, inactiveLayerStyle]}>
          {renderIcon?.({ focused: false, color: '#9CA396', size: 22 })}
        </Animated.View>
        <Animated.View style={[styles.iconLayer, activeLayerStyle]}>
          {renderIcon?.({ focused: true, color: '#84CC16', size: 22 })}
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}

function FloatingAppleTabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
  insets,
}: ExpoTabBarProps) {
  const [tabsWidth, setTabsWidth] = useState(0);
  const activeIndexSV = useSharedValue(state.index);
  const pillScaleSV = useSharedValue(1);
  const slotWidthSV = useSharedValue(0);

  const routeCount = state.routes.length || 5;
  const slotWidth = tabsWidth > 0 ? tabsWidth / routeCount : 0;

  useEffect(() => {
    slotWidthSV.value = slotWidth;
  }, [slotWidth, slotWidthSV]);

  useEffect(() => {
    activeIndexSV.value = withSpring(state.index, {
      damping: 16,
      stiffness: 250,
      mass: 0.72,
    });
    pillScaleSV.value = withSequence(
      withTiming(0.95, { duration: 75 }),
      withSpring(1, { damping: 13, stiffness: 260 })
    );
  }, [activeIndexSV, pillScaleSV, state.index]);

  const indicatorStyle = useAnimatedStyle(() => {
    const w = slotWidthSV.value;
    if (w <= 0) return { opacity: 0 };
    return {
      opacity: 1,
      width: w,
      transform: [
        { translateX: activeIndexSV.value * w },
        { scale: pillScaleSV.value },
      ],
    };
  });

  const handleTabsLayout = (e: LayoutChangeEvent) => {
    setTabsWidth(e.nativeEvent.layout.width);
  };

  const bottomOffset = Math.max(insets.bottom, 10) + 4;

  return (
    <View pointerEvents="box-none" style={styles.floatingHost}>
      <LinearGradient
        pointerEvents="none"
        colors={[
          'rgba(9, 10, 7, 0)',
          'rgba(9, 10, 7, 0.72)',
          'rgba(9, 10, 7, 0.94)',
        ]}
        style={[styles.bottomVignette, { height: bottomOffset + 78 }]}
      />

      <View
        style={[styles.capsuleOuter, { marginBottom: bottomOffset }]}
      >
        <LinearGradient
          pointerEvents="none"
          colors={[
            'rgba(247, 248, 243, 0.11)',
            'rgba(101, 163, 13, 0.04)',
            'rgba(9, 10, 7, 0.16)',
          ]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={StyleSheet.absoluteFill}
        />

        <View onLayout={handleTabsLayout} style={styles.tabsRow}>
          <Animated.View
            pointerEvents="none"
            style={[styles.activePill, indicatorStyle]}
          />
          {state.routes.map((route, index) => {
            const { options } = descriptors[route.key];
            const label =
              typeof options.tabBarLabel === 'string'
                ? options.tabBarLabel
                : options.title ?? route.name;
            const isFocused = state.index === index;

            const onPress = () => {
              const event = emitter.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });
              if (isFocused) {
                Haptics.selectionAsync().catch(() => {});
                DeviceEventEmitter.emit('imax:tabScrollToTop', route.name);
                pillScaleSV.value = withSequence(
                  withTiming(0.94, { duration: 75 }),
                  withSpring(1, { damping: 12, stiffness: 280 })
                );
              } else if (!event.defaultPrevented) {
                Haptics.selectionAsync().catch(() => {});
                navigateToTab(route.key);
              }
            };

            const onLongPress = () => {
              emitter.emit({
                type: 'tabLongPress',
                target: route.key,
              });
            };

            return (
              <AnimatedTabItem
                key={route.key}
                index={index}
                label={label}
                isFocused={isFocused}
                accessibilityLabel={options.tabBarAccessibilityLabel}
                activeIndexSV={activeIndexSV}
                renderIcon={options.tabBarIcon}
                onPress={onPress}
                onLongPress={onLongPress}
              />
            );
          })}
        </View>
      </View>
    </View>
  );
}

export default function TabLayout() {
  const { activeJobCount } = useDownloadManager();
  const { userAvatarUrl } = useLibrary();

  return (
    <Tabs
      tabBar={(props) => <FloatingAppleTabBar {...props} />}
      screenOptions={{
        headerShown: false,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, focused }) => (
            <Home size={22} color={color} strokeWidth={focused ? 2.3 : 1.75} />
          ),
        }}
      />
      <Tabs.Screen
        name="kdrama"
        options={{
          title: 'K-Drama',
          tabBarIcon: ({ color, focused }) => (
            <Heart size={22} color={color} strokeWidth={focused ? 2.3 : 1.75} />
          ),
        }}
      />
      <Tabs.Screen
        name="anime"
        options={{
          title: 'Anime',
          tabBarIcon: ({ color, focused }) => (
            <Cat size={22} color={color} strokeWidth={focused ? 2.3 : 1.75} />
          ),
        }}
      />
      <Tabs.Screen
        name="search"
        options={{
          title: 'Search',
          tabBarIcon: ({ color, focused }) => (
            <Search size={22} color={color} strokeWidth={focused ? 2.3 : 1.75} />
          ),
        }}
      />
      <Tabs.Screen
        name="my-imax"
        options={{
          title: 'IMAX',
          tabBarIcon: ({ focused }) => (
            <View
              style={[
                styles.imaxIconWrap,
                focused && styles.imaxIconWrapFocused,
              ]}
            >
              <CuteAvatar
                size={24}
                avatarUrl={userAvatarUrl}
                showBorder={false}
              />
              {activeJobCount > 0 && (
                <View style={styles.activeBadge}>
                  <TextBadge count={activeJobCount} />
                </View>
              )}
            </View>
          ),
        }}
      />
    </Tabs>
  );
}

function TextBadge({ count }: { count: number }) {
  return (
    <Animated.Text allowFontScaling={false} style={styles.activeBadgeText}>
      {count > 9 ? '9+' : count}
    </Animated.Text>
  );
}

const styles = StyleSheet.create({
  floatingHost: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  bottomVignette: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  capsuleOuter: {
    marginHorizontal: 16,
    width: '90%',
    maxWidth: 380,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(18, 21, 14, 0.90)',
    borderWidth: 1,
    borderColor: 'rgba(247, 248, 243, 0.14)',
    overflow: 'hidden',
    padding: CAPSULE_PAD,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.55,
    shadowRadius: 20,
    elevation: 18,
  },
  activePill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRadius: 23,
    backgroundColor: 'rgba(101, 163, 13, 0.22)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(132, 204, 22, 0.42)',
  },
  tabsRow: {
    flex: 1,
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
  },
  tabBtn: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconSlot: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconLayer: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  imaxIconWrap: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: 0.85,
  },
  imaxIconWrapFocused: {
    opacity: 1,
  },
  activeBadge: {
    position: 'absolute',
    top: -3,
    right: -7,
    minWidth: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: '#65A30D',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
    borderWidth: 1,
    borderColor: '#12150E',
  },
  activeBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
  },
});
