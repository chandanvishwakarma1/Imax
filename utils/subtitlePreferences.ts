import AsyncStorage from '@react-native-async-storage/async-storage';

export type SubtitlePosition = 'bottom' | 'lower' | 'middle' | 'top';

export interface SubtitleAppearance {
  color: string;
  fontSize: number;
  position: SubtitlePosition;
}

export const SUBTITLE_COLOR_OPTIONS = [
  { id: 'white', label: 'White', value: '#FFFFFF' },
  { id: 'yellow', label: 'Yellow', value: '#FFD43B' },
  { id: 'cyan', label: 'Cyan', value: '#38BDF8' },
  { id: 'green', label: 'Green', value: '#4ADE80' },
  { id: 'coral', label: 'Coral', value: '#FB7185' },
  { id: 'lavender', label: 'Lavender', value: '#C084FC' },
] as const;

export const SUBTITLE_POSITION_OPTIONS: {
  id: SubtitlePosition;
  label: string;
}[] = [
  { id: 'bottom', label: 'Bottom' },
  { id: 'lower', label: 'Lower' },
  { id: 'middle', label: 'Middle' },
  { id: 'top', label: 'Top' },
];

export const SUBTITLE_SIZE_MIN = 12;
export const SUBTITLE_SIZE_MAX = 28;
export const SUBTITLE_SIZE_STEP = 2;

export const DEFAULT_SUBTITLE_APPEARANCE: SubtitleAppearance = {
  color: '#FFFFFF',
  fontSize: 16,
  position: 'bottom',
};

const STORAGE_KEY = 'imax_subtitle_appearance_v1';

export async function loadSubtitleAppearance(): Promise<SubtitleAppearance> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SUBTITLE_APPEARANCE;
    const parsed = JSON.parse(raw);
    const validColor = SUBTITLE_COLOR_OPTIONS.some((c) => c.value === parsed?.color)
      ? parsed.color
      : DEFAULT_SUBTITLE_APPEARANCE.color;
    const validSize =
      typeof parsed?.fontSize === 'number' &&
      parsed.fontSize >= SUBTITLE_SIZE_MIN &&
      parsed.fontSize <= SUBTITLE_SIZE_MAX
        ? parsed.fontSize
        : DEFAULT_SUBTITLE_APPEARANCE.fontSize;
    const validPos = SUBTITLE_POSITION_OPTIONS.some((p) => p.id === parsed?.position)
      ? (parsed.position as SubtitlePosition)
      : DEFAULT_SUBTITLE_APPEARANCE.position;
    return {
      color: validColor,
      fontSize: validSize,
      position: validPos,
    };
  } catch {
    return DEFAULT_SUBTITLE_APPEARANCE;
  }
}

export async function saveSubtitleAppearance(prefs: SubtitleAppearance): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Non-fatal storage failure
  }
}
