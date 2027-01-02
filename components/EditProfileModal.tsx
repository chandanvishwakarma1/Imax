import { CuteAvatar } from '@/components/CuteAvatar';
import {
  AvatarOption,
  GENERAL_AVATAR_STYLES,
  getAvatarsForStyle,
  getDefaultJonnaAvatar,
  getJonnaAvatarsForGender,
  UserGender,
} from '@/utils/dicebear';
import { Image } from 'expo-image';
import { Mars, Venus, X } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Animated,
  Easing,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

interface EditProfileModalProps {
  visible: boolean;
  initialName: string;
  initialGender: UserGender;
  initialAvatarUrl: string;
  onSave: (profile: {
    name: string;
    gender: UserGender;
    avatarUrl: string;
  }) => void;
  onClose: () => void;
}

const EditAvatarTile = React.memo(function EditAvatarTile({
  url,
  selected,
  onSelect,
}: {
  url: string;
  selected: boolean;
  onSelect: (url: string) => void;
}) {
  return (
    <TouchableOpacity
      activeOpacity={0.78}
      delayPressIn={0}
      pressRetentionOffset={{ top: 16, bottom: 16, left: 16, right: 16 }}
      onPress={() => onSelect(url)}
      style={[styles.avatarTile, selected && styles.avatarTileSelected]}
    >
      <Image
        source={{ uri: url }}
        style={styles.avatarImg}
        contentFit="cover"
        cachePolicy="memory-disk"
        recyclingKey={url}
      />
    </TouchableOpacity>
  );
});

export default function EditProfileModal({
  visible,
  initialName,
  initialGender,
  initialAvatarUrl,
  onSave,
  onClose,
}: EditProfileModalProps) {
  const insets = useSafeAreaInsets();
  const normalizedGender: UserGender =
    initialGender === 'male' ? 'male' : 'female';

  const [nameInput, setNameInput] = useState(initialName);
  const [isNameFocused, setIsNameFocused] = useState(false);
  const [gender, setGender] = useState<UserGender>(normalizedGender);
  const [selectedAvatarUrl, setSelectedAvatarUrl] = useState(
    initialAvatarUrl || getDefaultJonnaAvatar(normalizedGender).url
  );
  const [activeStyleKey, setActiveStyleKey] = useState<string>('jonna');

  const [backdropOpacity] = useState(() => new Animated.Value(0));
  const [sheetTranslateY] = useState(() => new Animated.Value(520));

  useEffect(() => {
    if (!visible) return;
    Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(sheetTranslateY, {
        toValue: 0,
        damping: 22,
        stiffness: 260,
        mass: 0.85,
        useNativeDriver: true,
      }),
    ]).start();
  }, [visible, backdropOpacity, sheetTranslateY]);

  const animateClose = useCallback(
    (after?: () => void) => {
      Animated.parallel([
        Animated.timing(backdropOpacity, {
          toValue: 0,
          duration: 180,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(sheetTranslateY, {
          toValue: 520,
          duration: 200,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start(() => {
        after?.();
      });
    },
    [backdropOpacity, sheetTranslateY]
  );

  const backdropAnimStyle = { opacity: backdropOpacity };
  const sheetAnimStyle = { transform: [{ translateY: sheetTranslateY }] };

  const jonnaAvatars = useMemo(
    () => getJonnaAvatarsForGender(gender),
    [gender]
  );

  const styleTabs = useMemo(
    () => [
      { key: 'jonna', label: 'Jonna', items: jonnaAvatars },
      ...GENERAL_AVATAR_STYLES.map((meta) => ({
        key: meta.style,
        label: meta.label,
        items: getAvatarsForStyle(meta.style),
      })),
    ],
    [jonnaAvatars]
  );

  const activeItems: AvatarOption[] = useMemo(() => {
    return (
      styleTabs.find((tab) => tab.key === activeStyleKey)?.items ??
      jonnaAvatars
    );
  }, [styleTabs, activeStyleKey, jonnaAvatars]);

  const activeColumns = useMemo(() => {
    const cols: [AvatarOption, AvatarOption | undefined][] = [];
    for (let i = 0; i < activeItems.length; i += 2) {
      cols.push([activeItems[i], activeItems[i + 1]]);
    }
    return cols;
  }, [activeItems]);

  const handleGenderChange = (nextGender: UserGender) => {
    setGender(nextGender);
    const isJonnaSelected = jonnaAvatars.some(
      (a) => a.url === selectedAvatarUrl
    );
    if (isJonnaSelected) {
      setSelectedAvatarUrl(getDefaultJonnaAvatar(nextGender).url);
    }
  };

  const handleSelectAvatar = useCallback((url: string) => {
    setSelectedAvatarUrl(url);
  }, []);

  const handleDismiss = useCallback(() => {
    Keyboard.dismiss();
    animateClose(onClose);
  }, [animateClose, onClose]);

  const handleSave = () => {
    const payload = {
      name: nameInput.trim(),
      gender,
      avatarUrl: selectedAvatarUrl || getDefaultJonnaAvatar(gender).url,
    };
    Keyboard.dismiss();
    animateClose(() => onSave(payload));
  };

  return (
    <Modal
      visible={visible}
      animationType="none"
      transparent
      statusBarTranslucent
      onRequestClose={handleDismiss}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.modalRoot}
      >
        <Animated.View style={[styles.backdropOverlay, backdropAnimStyle]}>
          <Pressable style={styles.backdropTap} onPress={handleDismiss} />
        </Animated.View>

        <Animated.View
          style={[
            styles.sheet,
            sheetAnimStyle,
            { paddingBottom: Math.max(20, insets.bottom + 14) },
          ]}
        >
          <Pressable
            onPress={() => {
              setIsNameFocused(false);
              Keyboard.dismiss();
            }}
            accessible={false}
          >
            <View style={styles.handle} />

            <View style={styles.headerRow}>
              <Text style={styles.headerTitle}>Edit Profile</Text>
              <Pressable
                onPress={handleDismiss}
                hitSlop={10}
                style={({ pressed }) => [
                  styles.closeBtn,
                  pressed && { opacity: 0.7 },
                ]}
              >
                <X size={18} color="#9CA396" />
              </Pressable>
            </View>

          {/* Avatar Preview */}
          <View style={styles.previewRow}>
            <View style={styles.previewHalo}>
              <View style={styles.previewRing}>
                <CuteAvatar
                  size={76}
                  avatarUrl={selectedAvatarUrl}
                  showBorder={false}
                />
              </View>
            </View>
          </View>

          {/* Name */}
          <Text style={styles.fieldLabel}>Name</Text>
          <TextInput
            value={nameInput}
            onChangeText={setNameInput}
            placeholder="Enter your name"
            placeholderTextColor="#6E7568"
            maxLength={32}
            autoCapitalize="words"
            cursorColor="#84CC16"
            selectionColor="#84CC16"
            onPressIn={() => setIsNameFocused(true)}
            onFocus={() => setIsNameFocused(true)}
            onBlur={() => setIsNameFocused(false)}
            returnKeyType="done"
            onSubmitEditing={Keyboard.dismiss}
            style={[styles.nameInput, isNameFocused && styles.nameInputFocused]}
          />

          {/* Gender */}
          <Text style={styles.fieldLabel}>Gender</Text>
          <View style={styles.genderRow}>
            <Pressable
              onPress={() => handleGenderChange('female')}
              style={[
                styles.genderPill,
                gender === 'female' && styles.genderPillActive,
              ]}
            >
              <Venus
                size={15}
                color={gender === 'female' ? '#84CC16' : '#9CA396'}
              />
              <Text
                style={[
                  styles.genderPillText,
                  gender === 'female' && styles.genderPillTextActive,
                ]}
              >
                Female
              </Text>
            </Pressable>

            <Pressable
              onPress={() => handleGenderChange('male')}
              style={[
                styles.genderPill,
                gender === 'male' && styles.genderPillActive,
              ]}
            >
              <Mars
                size={15}
                color={gender === 'male' ? '#84CC16' : '#9CA396'}
              />
              <Text
                style={[
                  styles.genderPillText,
                  gender === 'male' && styles.genderPillTextActive,
                ]}
              >
                Male
              </Text>
            </Pressable>
          </View>

          {/* Avatar Style Tabs */}
          <Text style={styles.fieldLabel}>Avatar</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.styleTabsRow}
            style={styles.styleTabsScroll}
          >
            {styleTabs.map((tab) => {
              const active = tab.key === activeStyleKey;
              return (
                <Pressable
                  key={tab.key}
                  onPress={() => setActiveStyleKey(tab.key)}
                  style={[styles.styleTab, active && styles.styleTabActive]}
                >
                  <Text
                    style={[
                      styles.styleTabText,
                      active && styles.styleTabTextActive,
                    ]}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Avatar 2-Row Horizontal Grid */}
          <FlatList
            horizontal
            data={activeColumns}
            extraData={selectedAvatarUrl}
            keyExtractor={([topItem]) => topItem.id}
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={styles.avatarList}
            contentContainerStyle={styles.avatarListContent}
            renderItem={({ item: [topItem, bottomItem] }) => (
              <View style={styles.avatarColumn}>
                <EditAvatarTile
                  url={topItem.url}
                  selected={selectedAvatarUrl === topItem.url}
                  onSelect={handleSelectAvatar}
                />
                {bottomItem ? (
                  <EditAvatarTile
                    url={bottomItem.url}
                    selected={selectedAvatarUrl === bottomItem.url}
                    onSelect={handleSelectAvatar}
                  />
                ) : null}
              </View>
            )}
          />

          <Pressable
            onPress={handleSave}
            disabled={!nameInput.trim()}
            style={({ pressed }) => [
              styles.saveBtn,
              !nameInput.trim() && styles.saveBtnDisabled,
              pressed && nameInput.trim() && styles.saveBtnPressed,
            ]}
          >
            <Text style={styles.saveBtnText}>Save Changes</Text>
          </Pressable>
          </Pressable>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdropOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
  },
  backdropTap: {
    flex: 1,
  },
  sheet: {
    backgroundColor: '#0E100A',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: 'rgba(247, 248, 243, 0.08)',
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  handle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(247, 248, 243, 0.16)',
    marginBottom: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  headerTitle: {
    color: '#F7F8F3',
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#161A11',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewRow: {
    alignItems: 'center',
    marginBottom: 14,
  },
  previewHalo: {
    padding: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(101, 163, 13, 0.14)',
  },
  previewRing: {
    padding: 2.5,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: '#84CC16',
  },
  fieldLabel: {
    color: '#9CA396',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
    marginBottom: 7,
  },
  nameInput: {
    width: '100%',
    height: 48,
    borderRadius: 13,
    backgroundColor: '#14170F',
    borderWidth: 1.5,
    borderColor: 'rgba(247, 248, 243, 0.12)',
    paddingHorizontal: 14,
    color: '#F7F8F3',
    fontSize: 15.5,
    fontWeight: '600',
    marginBottom: 14,
  },
  nameInputFocused: {
    borderWidth: 2,
    borderColor: '#84CC16',
  },
  genderRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  genderPill: {
    paddingHorizontal: 16,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#14170F',
    borderWidth: 1,
    borderColor: 'rgba(247, 248, 243, 0.1)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  genderPillActive: {
    backgroundColor: 'rgba(101, 163, 13, 0.16)',
    borderColor: '#84CC16',
  },
  genderPillText: {
    color: '#9CA396',
    fontSize: 13.5,
    fontWeight: '600',
  },
  genderPillTextActive: {
    color: '#F7F8F3',
    fontWeight: '700',
  },
  styleTabsScroll: {
    flexGrow: 0,
    marginBottom: 10,
  },
  styleTabsRow: {
    gap: 7,
  },
  styleTab: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: '#14170F',
    borderWidth: 1,
    borderColor: 'rgba(247, 248, 243, 0.08)',
  },
  styleTabActive: {
    backgroundColor: 'rgba(101, 163, 13, 0.18)',
    borderColor: '#84CC16',
  },
  styleTabText: {
    color: '#9CA396',
    fontSize: 12.5,
    fontWeight: '600',
  },
  styleTabTextActive: {
    color: '#F7F8F3',
    fontWeight: '700',
  },
  avatarList: {
    flexGrow: 0,
    marginBottom: 18,
  },
  avatarListContent: {
    gap: 8,
  },
  avatarColumn: {
    gap: 8,
  },
  avatarTile: {
    width: 58,
    height: 58,
    padding: 4,
    borderRadius: 15,
    backgroundColor: '#14170F',
    borderWidth: 2,
    borderColor: 'rgba(247, 248, 243, 0.06)',
  },
  avatarTileSelected: {
    borderColor: '#84CC16',
    backgroundColor: 'rgba(101, 163, 13, 0.14)',
  },
  avatarImg: {
    width: '100%',
    height: '100%',
    borderRadius: 10,
  },
  saveBtn: {
    width: '100%',
    height: 48,
    borderRadius: 24,
    backgroundColor: '#F7F8F3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.99 }],
  },
  saveBtnDisabled: {
    opacity: 0.42,
  },
  saveBtnText: {
    color: '#090A07',
    fontSize: 15,
    fontWeight: '700',
  },
});
