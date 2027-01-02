export type UserGender = 'male' | 'female' | 'other';
export type DiceBearStyle =
  | 'jonna'
  | 'shape-face'
  | 'moods'
  | 'critters'
  | 'clay'
  | 'cameo'
  | 'gaze'
  | 'glass'
  | 'thumbs'
  | 'fun-emoji';

export interface AvatarOption {
  id: string;
  style: DiceBearStyle;
  seed: string;
  url: string;
}

export interface AvatarStyleMeta {
  style: Exclude<DiceBearStyle, 'jonna'>;
  label: string;
}

export const GENERAL_AVATAR_STYLES: readonly AvatarStyleMeta[] = [
  { style: 'shape-face', label: 'Shape Face' },
  { style: 'gaze', label: 'Gaze' },
  { style: 'critters', label: 'Critters' },
  { style: 'moods', label: 'Moods' },
  { style: 'clay', label: 'Clay' },
  { style: 'glass', label: 'Glass' },
  { style: 'cameo', label: 'Cameo' },
  { style: 'thumbs', label: 'Thumbs' },
  { style: 'fun-emoji', label: 'Fun Emoji' },
];

const FEMALE_JONNA_SEEDS = [
  'Zoe',
  'Nora',
  'Chloe',
  'Ivy',
  'Mila',
  'Hannah',
  'Nadia',
  'Clara',
  'Aria',
  'Sofia',
  'Maya',
  'Elena',
  'Riya',
  'Sana',
  'Tara',
  'Leah',
] as const;

const MALE_JONNA_SEEDS = [
  'Owen',
  'Arjun',
  'Lucas',
  'Daniel',
  'Kabir',
  'Victor',
  'Aarav',
  'Rohan',
  'Liam',
  'Noah',
  'Ethan',
  'Dev',
  'Kiran',
  'Leo',
  'Sam',
  'Zayn',
] as const;

const GENERAL_STYLE_SEEDS = [
  'Mochi',
  'Kiki',
  'Pebble',
  'Boba',
  'Yuzu',
  'Pixel',
  'Sprout',
  'Kiwi',
  'Sunny',
  'Pip',
  'Cloud',
  'Breeze',
  'Mango',
  'Comet',
  'Nori',
  'Echo',
] as const;

export function buildJonnaAvatarUrl(
  seed: string,
  gender: UserGender,
  variantIndex = 0
): string {
  if (gender === 'female') {
    const hairTag = variantIndex % 2 === 0 ? 'hairLength:long' : 'hairLength:medium';
    return `https://api.dicebear.com/11.x/jonna/png?seed=${encodeURIComponent(
      seed
    )}&size=192&facialHairProbability=0&tags=${hairTag},!facialHair`;
  }
  if (gender === 'male') {
    return `https://api.dicebear.com/11.x/jonna/png?seed=${encodeURIComponent(
      seed
    )}&size=192&facialHairProbability=60&tags=hairLength:short`;
  }
  return `https://api.dicebear.com/11.x/jonna/png?seed=${encodeURIComponent(
    seed
  )}&size=192&facialHairProbability=25`;
}

export function buildStyleAvatarUrl(
  style: Exclude<DiceBearStyle, 'jonna'>,
  seed: string
): string {
  return `https://api.dicebear.com/11.x/${style}/png?seed=${encodeURIComponent(
    seed
  )}&size=192`;
}

export function buildShapeFaceAvatarUrl(seed: string): string {
  return buildStyleAvatarUrl('shape-face', seed);
}

/**
 * Returns gender-appropriate Jonna avatars:
 * - female -> female avatars only
 * - male -> male avatars only
 * - other -> balanced mix
 */
export function getJonnaAvatarsForGender(gender: UserGender): AvatarOption[] {
  if (gender === 'female') {
    return FEMALE_JONNA_SEEDS.map((seed, idx) => ({
      id: `jonna-f-${seed}`,
      style: 'jonna',
      seed,
      url: buildJonnaAvatarUrl(seed, 'female', idx),
    }));
  }
  if (gender === 'male') {
    return MALE_JONNA_SEEDS.map((seed, idx) => ({
      id: `jonna-m-${seed}`,
      style: 'jonna',
      seed,
      url: buildJonnaAvatarUrl(seed, 'male', idx),
    }));
  }
  const mixed: AvatarOption[] = [];
  for (let i = 0; i < 8; i++) {
    const f = FEMALE_JONNA_SEEDS[i];
    const m = MALE_JONNA_SEEDS[i];
    mixed.push({
      id: `jonna-f-${f}`,
      style: 'jonna',
      seed: f,
      url: buildJonnaAvatarUrl(f, 'female', i),
    });
    mixed.push({
      id: `jonna-m-${m}`,
      style: 'jonna',
      seed: m,
      url: buildJonnaAvatarUrl(m, 'male', i),
    });
  }
  return mixed;
}

/**
 * General styles have no gender constraints.
 */
export function getAvatarsForStyle(
  style: Exclude<DiceBearStyle, 'jonna'>
): AvatarOption[] {
  return GENERAL_STYLE_SEEDS.map((seed) => ({
    id: `${style}-${seed}`,
    style,
    seed: `${style}-${seed}`,
    url: buildStyleAvatarUrl(style, `${style}-${seed}`),
  }));
}

export function getShapeFaceAvatars(): AvatarOption[] {
  return getAvatarsForStyle('shape-face');
}

export function getDefaultJonnaAvatar(gender: UserGender): AvatarOption {
  return getJonnaAvatarsForGender(gender)[0];
}
