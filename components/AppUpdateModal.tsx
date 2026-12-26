import { ApkUpdateInfo } from '@/utils/apkUpdater';
import { formatBytes } from '@/utils/hlsDownloader';
import { ArrowDownToLine, RefreshCw, Sparkles, X } from 'lucide-react-native';
import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export type ActiveUpdatePrompt =
  | {
      kind: 'apk';
      info: ApkUpdateInfo;
      isPreview?: boolean;
    }
  | {
      kind: 'ota';
      channel: string;
      updateId?: string;
      isPreview?: boolean;
    };

interface AppUpdateModalProps {
  prompt: ActiveUpdatePrompt | null;
  onUpdateNow: () => void;
  onLater: () => void;
}

export default function AppUpdateModal({
  prompt,
  onUpdateNow,
  onLater,
}: AppUpdateModalProps) {
  const insets = useSafeAreaInsets();
  const visible = Boolean(prompt);
  const isApk = prompt?.kind === 'apk';

  const versionBadge = isApk
    ? `v${prompt.info.appVersion} • Build ${prompt.info.remoteVersionCode}${
        prompt.info.assetSizeBytes ? ` • ${formatBytes(prompt.info.assetSizeBytes)}` : ''
      }`
    : prompt?.kind === 'ota'
      ? `OTA Patch • ${prompt.channel}${
          prompt.updateId ? ` • #${prompt.updateId.slice(0, 8)}` : ''
        }`
      : '';

  const notesText = isApk
    ? prompt.info.releaseNotes
    : 'A lighter JavaScript & UI update has finished downloading in the background and is ready to apply.';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onLater}
    >
      {prompt ? (
        <View style={[styles.backdrop, { paddingBottom: Math.max(20, insets.bottom) }]}>
          <View style={styles.card}>
            <View style={styles.header}>
              <View style={styles.headerLeft}>
                <View style={styles.iconBadge}>
                  {isApk ? (
                    <ArrowDownToLine size={18} color="#FFFFFF" />
                  ) : (
                    <RefreshCw size={17} color="#FFFFFF" />
                  )}
                </View>
                <View style={styles.titleWrap}>
                  <Text style={styles.title}>
                    {isApk ? 'Update Available' : 'App Update Ready'}
                  </Text>
                  <Text style={styles.subtitle}>
                    {prompt.isPreview
                      ? 'Preview Mode'
                      : isApk
                        ? `Installed Build ${prompt.info.installedVersionCode}`
                        : 'Restart required to apply'}
                  </Text>
                </View>
              </View>
              <Pressable onPress={onLater} hitSlop={10} style={styles.closeBtn}>
                <X size={18} color="#A3A3A3" />
              </Pressable>
            </View>

            <View style={styles.versionPill}>
              <Sparkles size={13} color="#E50914" />
              <Text style={styles.versionPillText} numberOfLines={1}>
                {versionBadge}
              </Text>
            </View>

            <Text style={styles.notesLabel}>
              {isApk ? 'Release Notes' : 'Update Details'}
            </Text>
            <ScrollView
              style={styles.notesScroll}
              contentContainerStyle={styles.notesScrollContent}
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.notesText}>{notesText}</Text>
            </ScrollView>

            {isApk && (
              <Text style={styles.helperHint}>
                Android will download {prompt.info.assetName} and ask for your confirmation before installing.
              </Text>
            )}

            <View style={styles.actions}>
              <Pressable
                onPress={onLater}
                style={({ pressed }) => [styles.laterBtn, pressed && { opacity: 0.82 }]}
              >
                <Text style={styles.laterText}>Later</Text>
              </Pressable>
              <Pressable
                onPress={onUpdateNow}
                style={({ pressed }) => [styles.updateBtn, pressed && { opacity: 0.88 }]}
              >
                <Text style={styles.updateText}>
                  {isApk ? 'Update Now' : 'Restart Now'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.82)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: '#141414',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#262626',
    padding: 18,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  iconBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#E50914',
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleWrap: {
    flex: 1,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 17.5,
    fontWeight: '800',
  },
  subtitle: {
    color: '#9CA3AF',
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    padding: 4,
  },
  versionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(229, 9, 20, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(229, 9, 20, 0.35)',
    borderRadius: 8,
    paddingHorizontal: 11,
    paddingVertical: 8,
    marginBottom: 14,
  },
  versionPillText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
    flex: 1,
  },
  notesLabel: {
    color: '#A3A3A3',
    fontSize: 11.5,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 6,
  },
  notesScroll: {
    maxHeight: 150,
    backgroundColor: '#0D0D0D',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#222222',
    marginBottom: 12,
  },
  notesScrollContent: {
    padding: 12,
  },
  notesText: {
    color: '#E5E5E5',
    fontSize: 13.5,
    lineHeight: 20,
  },
  helperHint: {
    color: '#8C8C8C',
    fontSize: 11.5,
    lineHeight: 16,
    marginBottom: 14,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
  },
  laterBtn: {
    flex: 1,
    backgroundColor: '#242424',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  laterText: {
    color: '#D4D4D4',
    fontSize: 14,
    fontWeight: '700',
  },
  updateBtn: {
    flex: 1.35,
    backgroundColor: '#E50914',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  updateText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
});
