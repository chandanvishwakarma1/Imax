import { ApkUpdateInfo } from '@/utils/apkUpdater';
import { formatBytes } from '@/utils/hlsDownloader';
import { LinearGradient } from 'expo-linear-gradient';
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
      downloadedAt?: string;
      message?: string;
      isPreview?: boolean;
    };

interface AppUpdateModalProps {
  prompt: ActiveUpdatePrompt | null;
  isDownloadingApk?: boolean;
  apkDownloadProgress?: number | null;
  onUpdateNow: () => void;
  onLater: () => void;
}

export default function AppUpdateModal({
  prompt,
  isDownloadingApk = false,
  apkDownloadProgress = null,
  onUpdateNow,
  onLater,
}: AppUpdateModalProps) {
  const insets = useSafeAreaInsets();
  const visible = Boolean(prompt);
  const isApk = prompt?.kind === 'apk';

  const formattedOtaTime =
    prompt?.kind === 'ota' && prompt.downloadedAt
      ? (() => {
          const d = new Date(prompt.downloadedAt);
          return Number.isNaN(d.getTime())
            ? null
            : d.toLocaleString(undefined, {
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              });
        })()
      : null;

  const versionBadge = isApk
    ? `Installed Build ${prompt.info.installedVersionCode} → New Build ${prompt.info.remoteVersionCode}${
        prompt.info.assetSizeBytes ? ` • ${formatBytes(prompt.info.assetSizeBytes)}` : ''
      }`
    : prompt?.kind === 'ota'
      ? `${prompt.channel}${
          prompt.updateId ? ` • #${prompt.updateId.slice(0, 8)}` : ''
        }\n${formattedOtaTime ? `Downloaded ${formattedOtaTime}` : 'Downloaded & Ready'}`
      : '';

  const notesText = isApk
    ? prompt.info.releaseNotes
    : prompt?.kind === 'ota' && prompt.message?.trim()
      ? prompt.message.trim()
      : 'An over-the-air JavaScript & UI update has finished downloading and is ready to apply.';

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
            <LinearGradient
              colors={['rgba(101, 163, 13, 0.24)', 'rgba(20, 20, 20, 0)']}
              start={{ x: 0, y: 0 }}
              end={{ x: 0, y: 1 }}
              style={styles.headerGradient}
            >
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
                          ? `IMAX v${prompt.info.appVersion}`
                          : 'Restart required to apply'}
                    </Text>
                  </View>
                </View>
                <Pressable onPress={onLater} hitSlop={10} style={styles.closeBtn}>
                  <X size={18} color="#A3A3A3" />
                </Pressable>
              </View>
            </LinearGradient>

            <View style={styles.body}>
              <View style={styles.versionPill}>
                <Sparkles size={13} color="#84CC16" />
                <Text style={styles.versionPillText} numberOfLines={2}>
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

              {isApk && isDownloadingApk && (
                <View style={styles.progressSection}>
                  <View style={styles.progressHeader}>
                    <Text style={styles.progressLabel}>
                      {apkDownloadProgress != null && apkDownloadProgress >= 1
                        ? 'Opening Android installer...'
                        : 'Downloading APK inside app...'}
                    </Text>
                    <Text style={styles.progressPct}>
                      {typeof apkDownloadProgress === 'number'
                        ? `${Math.round(apkDownloadProgress * 100)}%`
                        : '0%'}
                    </Text>
                  </View>
                  <View style={styles.progressTrack}>
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${Math.round(
                            Math.min(1, Math.max(0, apkDownloadProgress ?? 0)) * 100
                          )}%`,
                        },
                      ]}
                    />
                  </View>
                </View>
              )}

              {isApk && !isDownloadingApk && (
                <Text style={styles.helperHint}>
                  Downloads {prompt.info.assetName} inside the app and opens Android&apos;s installer directly.
                </Text>
              )}

              <View style={styles.actions}>
                <Pressable
                  onPress={onLater}
                  disabled={isApk && isDownloadingApk}
                  style={({ pressed }) => [
                    styles.laterBtn,
                    isApk && isDownloadingApk && { opacity: 0.45 },
                    pressed && { opacity: 0.82 },
                  ]}
                >
                  <Text style={styles.laterText}>Later</Text>
                </Pressable>
                <Pressable
                  onPress={onUpdateNow}
                  disabled={isApk && isDownloadingApk}
                  style={({ pressed }) => [
                    styles.updateBtn,
                    isApk && isDownloadingApk && { opacity: 0.65 },
                    pressed && { opacity: 0.88 },
                  ]}
                >
                  <Text style={styles.updateText}>
                    {isApk
                      ? isDownloadingApk
                        ? 'Downloading...'
                        : 'Update Now'
                      : 'Restart Now'}
                  </Text>
                </Pressable>
              </View>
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
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#2A2A2A',
    overflow: 'hidden',
  },
  headerGradient: {
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 14,
  },
  body: {
    paddingHorizontal: 18,
    paddingBottom: 18,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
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
    backgroundColor: '#65A30D',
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
    backgroundColor: 'rgba(101, 163, 13, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(101, 163, 13, 0.35)',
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
  progressSection: {
    marginBottom: 14,
    gap: 6,
  },
  progressHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  progressLabel: {
    color: '#D4D4D4',
    fontSize: 12,
    fontWeight: '600',
  },
  progressPct: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: '#262626',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#65A30D',
    borderRadius: 3,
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
    backgroundColor: '#65A30D',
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
