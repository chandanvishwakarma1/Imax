const NOISE_REGEX =
  /\((?:uncensored|censored|sub|dub|tv|ova|ona|special|hd|raw)\)|\[(?:uncensored|censored|sub|dub)\]/gi;
const SUFFIX_NOISE_REGEX =
  /\b(?:the animation|uncensored|censored|episode\s*\d+|ep\s*\d+|season\s*\d+)\b/gi;

export function normalizeTitleText(raw, stripNoise = false) {
  if (!raw) return '';
  let value = String(raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`]/g, '')
    .toLowerCase();

  if (stripNoise) {
    value = value.replace(NOISE_REGEX, ' ').replace(SUFFIX_NOISE_REGEX, ' ');
  }

  return value
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getBigrams(str) {
  const compact = str.replace(/\s+/g, '');
  const map = new Map();
  if (compact.length < 2) {
    if (compact.length === 1) map.set(compact, 1);
    return map;
  }
  for (let i = 0; i < compact.length - 1; i++) {
    const bg = compact.slice(i, i + 2);
    map.set(bg, (map.get(bg) || 0) + 1);
  }
  return map;
}

export function computeTitleSimilarityPct(aRaw, bRaw) {
  const pairScores = [];

  for (const stripNoise of [false, true]) {
    const a = normalizeTitleText(aRaw, stripNoise);
    const b = normalizeTitleText(bRaw, stripNoise);
    if (!a || !b) continue;
    if (a === b) return stripNoise ? 98 : 100;

    const tokensA = a.split(' ').filter(Boolean);
    const tokensB = b.split(' ').filter(Boolean);
    const setA = new Set(tokensA);
    const setB = new Set(tokensB);

    let tokenHits = 0;
    for (const t of setA) {
      if (setB.has(t)) tokenHits++;
    }
    const unionSize = new Set([...setA, ...setB]).size;
    const jaccard = unionSize > 0 ? tokenHits / unionSize : 0;

    const bgA = getBigrams(a);
    const bgB = getBigrams(b);
    let bgHits = 0;
    let totalA = 0;
    let totalB = 0;
    for (const c of bgA.values()) totalA += c;
    for (const [bg, cA] of bgA.entries()) {
      const cB = bgB.get(bg) || 0;
      if (cB > 0) bgHits += Math.min(cA, cB);
    }
    for (const c of bgB.values()) totalB += c;
    const dice = totalA + totalB > 0 ? (2 * bgHits) / (totalA + totalB) : 0;

    let containBonus = 0;
    if ((a.length >= 6 && b.includes(a)) || (b.length >= 6 && a.includes(b))) {
      const lenRatio = Math.min(a.length, b.length) / Math.max(a.length, b.length);
      containBonus = lenRatio >= 0.5 ? 0.72 + lenRatio * 0.24 : 0;
    }

    const blended = Math.max(dice * 0.65 + jaccard * 0.35, containBonus);
    pairScores.push(Math.round(Math.min(97, blended * 100)));
  }

  return pairScores.length > 0 ? Math.max(...pairScores) : 0;
}

export function buildExpectedAliases({
  title,
  englishTitle,
  romajiTitle,
  nativeTitle,
  synonyms = [],
}) {
  const candidates = [];
  const pushUnique = (label, text) => {
    const clean = String(text || '').trim();
    if (!clean) return;
    const norm = normalizeTitleText(clean, false);
    if (!norm) return;
    if (candidates.some((c) => normalizeTitleText(c.text, false) === norm)) return;
    candidates.push({ label, text: clean });
  };

  pushUnique('English', englishTitle);
  pushUnique('Romaji', romajiTitle);
  pushUnique('Native', nativeTitle);
  pushUnique('Title', title);
  for (const syn of synonyms) {
    pushUnique('Alias', syn);
  }
  return candidates;
}

export function scoreCandidateTitlesAgainstAliases(candidateTexts, expectedAliases) {
  let bestScore = 0;
  let matchedAliasLabel = expectedAliases[0]?.label || 'Title';
  let candidateUsed = '';

  for (const cand of candidateTexts) {
    const cleanCand = String(cand || '').trim();
    if (!cleanCand) continue;
    for (const alias of expectedAliases) {
      const score = computeTitleSimilarityPct(cleanCand, alias.text);
      if (score > bestScore) {
        bestScore = score;
        matchedAliasLabel = alias.label;
        candidateUsed = cleanCand;
      }
    }
  }

  return { score: bestScore, matchedAliasLabel, candidateUsed };
}

export function slugToReadableTitle(slug) {
  return String(slug || '')
    .replace(/-episode-\d+.*$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
