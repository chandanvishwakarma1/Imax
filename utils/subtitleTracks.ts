import type { ImaxSubtitleTrack } from '@/api/anilist';

export const SUBTITLE_LANGUAGE_MAP: Record<string, string> = {
  en: 'English',
  eng: 'English',
  enm: 'English',
  es: 'Spanish',
  spa: 'Spanish',
  'es-419': 'Spanish (Latin America)',
  'es-la': 'Spanish (Latin America)',
  pt: 'Portuguese',
  por: 'Portuguese',
  'pt-br': 'Portuguese (Brazil)',
  fr: 'French',
  fre: 'French',
  fra: 'French',
  de: 'German',
  deu: 'German',
  ger: 'German',
  it: 'Italian',
  ita: 'Italian',
  ru: 'Russian',
  rus: 'Russian',
  ar: 'Arabic',
  ara: 'Arabic',
  ja: 'Japanese',
  jpn: 'Japanese',
  ko: 'Korean',
  kor: 'Korean',
  zh: 'Chinese',
  chi: 'Chinese',
  zho: 'Chinese',
  hi: 'Hindi',
  hin: 'Hindi',
  id: 'Indonesian',
  ind: 'Indonesian',
  ms: 'Malay',
  may: 'Malay',
  th: 'Thai',
  tha: 'Thai',
  vi: 'Vietnamese',
  vie: 'Vietnamese',
  tr: 'Turkish',
  tur: 'Turkish',
  bn: 'Bengali',
  ben: 'Bengali',
  fa: 'Persian',
  per: 'Persian',
  pl: 'Polish',
  pol: 'Polish',
  sw: 'Swahili',
  swa: 'Swahili',
  nl: 'Dutch',
  dut: 'Dutch',
  nld: 'Dutch',
  sv: 'Swedish',
  swe: 'Swedish',
  no: 'Norwegian',
  nor: 'Norwegian',
  da: 'Danish',
  dan: 'Danish',
  fi: 'Finnish',
  fin: 'Finnish',
  el: 'Greek',
  gre: 'Greek',
  he: 'Hebrew',
  heb: 'Hebrew',
  uk: 'Ukrainian',
  ukr: 'Ukrainian',
  cs: 'Czech',
  cze: 'Czech',
  ro: 'Romanian',
  rum: 'Romanian',
  hu: 'Hungarian',
  hun: 'Hungarian',
};

const GENERIC_SUB_NAMES = new Set([
  'unknown',
  'und',
  'cc',
  'sub',
  'subs',
  'subtitle',
  'subtitles',
  'default',
  'auto',
  'none',
]);

const URL_LANG_RE =
  /(?:^|[_/-])(es-419|pt-br|en|eng|es|spa|pt|por|fr|fre|fra|de|deu|ger|it|ita|ru|rus|ar|ara|ja|jpn|ko|kor|zh|chi|zho|hi|hin|id|ind|ms|may|th|tha|vi|vie|tr|tur|bn|ben|fa|per|pl|pol|sw|swa|nl|sv|no|da|fi|el|he|uk|cs|ro|hu)(?:[_.-]|$)/i;

export interface RawSubtitleInput {
  url?: string | null;
  file?: string | null;
  language?: string | null;
  label?: string | null;
  title?: string | null;
  name?: string | null;
  lang?: string | null;
  srclang?: string | null;
  kind?: string | null;
  isDefault?: boolean;
  default?: boolean;
  headers?: Record<string, string>;
}

/**
 * Resolves an explicit language code/label or URL filename segment to a clean human-readable name.
 */
export function resolveSubtitleLanguage(
  rawValue?: string | null,
  fileUrl?: string | null
): string {
  const clean = (rawValue || '').trim();
  const suffixMatch = clean.match(/^(.*?)(\s*\([^)]+\))$/);
  const core = (suffixMatch ? suffixMatch[1] : clean).trim();
  const badgeSuffix = suffixMatch ? suffixMatch[2] : '';

  if (core && !GENERIC_SUB_NAMES.has(core.toLowerCase())) {
    const lower = core.toLowerCase();
    if (SUBTITLE_LANGUAGE_MAP[lower]) {
      return `${SUBTITLE_LANGUAGE_MAP[lower]}${badgeSuffix}`;
    }
    const prefix = lower.split(/[\s_-]/)[0];
    if (SUBTITLE_LANGUAGE_MAP[prefix] && core.length <= 6) {
      return `${SUBTITLE_LANGUAGE_MAP[prefix]}${badgeSuffix}`;
    }
    return clean;
  }

  if (fileUrl) {
    const urlMatch = fileUrl.match(URL_LANG_RE);
    if (urlMatch) {
      const mapped = SUBTITLE_LANGUAGE_MAP[urlMatch[1].toLowerCase()];
      if (mapped) return `${mapped}${badgeSuffix}`;
    }
  }

  return badgeSuffix ? `English${badgeSuffix}` : 'English';
}

/**
 * Filters out storyboard/thumbnail VTT tracks that providers emit for timeline scrub previews.
 */
export function isThumbnailSubtitleTrack(raw: RawSubtitleInput): boolean {
  const kind = String(raw.kind || '').trim().toLowerCase();
  if (kind === 'thumbnails' || kind === 'metadata') return true;

  const url = String(raw.url || raw.file || '').trim();
  if (/\/thumbnails?(?:[_./-]|$)|thumbnails?\.vtt|\/sprites?\b|storyboard/i.test(url)) {
    return true;
  }

  const label = `${raw.label || ''} ${raw.language || ''}`.toLowerCase();
  return /\bthumbnails?\b|\bstoryboard\b/.test(label);
}

function canonicalSubtitleKey(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    if (
      /\.(vtt|srt|ass|ssa|dfxp|ttml)$/i.test(u.pathname) ||
      /\/file\/\d+/i.test(u.pathname)
    ) {
      return u.pathname;
    }
    return `${u.pathname}${u.search}`;
  } catch {
    return rawUrl.split('?')[0] || rawUrl;
  }
}

/**
 * Deduplicates, strips storyboard VTTs, normalizes language names, numbers duplicate tracks,
 * and sorts English & default tracks first.
 */
export function normalizeSubtitleTracks(
  tracks: RawSubtitleInput[]
): ImaxSubtitleTrack[] {
  const seenKeys = new Set<string>();
  const intermediate: {
    track: ImaxSubtitleTrack;
    baseLabel: string;
  }[] = [];

  for (const item of tracks) {
    const fileUrl = String(item.url || item.file || '').trim();
    if (!fileUrl || !/^https?:\/\//i.test(fileUrl)) continue;
    if (isThumbnailSubtitleTrack(item)) continue;

    const pathKey = canonicalSubtitleKey(fileUrl);
    if (seenKeys.has(pathKey)) continue;
    seenKeys.add(pathKey);

    const lang = resolveSubtitleLanguage(
      item.language || item.srclang || item.lang,
      fileUrl
    );
    const labelRaw =
      item.label || item.title || item.name || item.language || item.lang || item.srclang;
    const baseLabel = resolveSubtitleLanguage(labelRaw, fileUrl);
    const isDefault = Boolean(item.isDefault ?? item.default);

    intermediate.push({
      baseLabel,
      track: {
        url: fileUrl,
        language: lang,
        label: baseLabel,
        isDefault,
        ...(item.headers && Object.keys(item.headers).length > 0
          ? { headers: item.headers }
          : {}),
      },
    });
  }

  intermediate.sort((a, b) => {
    const aEn = /english|^en$/i.test(a.track.language) ? 0 : 1;
    const bEn = /english|^en$/i.test(b.track.language) ? 0 : 1;
    if (aEn !== bEn) return aEn - bEn;
    if (a.track.isDefault !== b.track.isDefault) return a.track.isDefault ? -1 : 1;
    return a.baseLabel.localeCompare(b.baseLabel, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  });

  const labelCounts = new Map<string, number>();
  for (const entry of intermediate) {
    labelCounts.set(entry.baseLabel, (labelCounts.get(entry.baseLabel) || 0) + 1);
  }

  const labelIndices = new Map<string, number>();
  return intermediate.map((entry) => {
    const count = labelCounts.get(entry.baseLabel) || 1;
    if (count <= 1) return entry.track;
    const nextIdx = (labelIndices.get(entry.baseLabel) || 0) + 1;
    labelIndices.set(entry.baseLabel, nextIdx);
    return {
      ...entry.track,
      label: `${entry.baseLabel} ${nextIdx}`,
    };
  });
}
