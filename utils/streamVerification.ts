export type MatchMethod =
  | 'id'
  | 'tmdb_id'
  | 'alias_exact'
  | 'alias_fuzzy'
  | 'fallback_first'
  | 'unverified';

export type VerificationStatus = 'verified' | 'partial' | 'mismatch';

export interface StreamVerificationSourceMeta {
  matchedBy: MatchMethod;
  idType?: 'anilist' | 'mal' | 'tmdb' | 'imdb';
  matchedId?: string;
  upstreamTitle?: string;
  upstreamEpisode?: number | null;
  matchedAliasLabel?: string;
  similarityPct?: number;
  notes?: string;
}

export interface PlaybackVerificationContext {
  displayTitle: string;
  englishTitle?: string;
  romajiTitle?: string;
  nativeTitle?: string;
  synonyms?: string[];
  mediaType: 'movie' | 'tv';
  season?: number;
  episode?: number;
  anilistId?: number;
  malId?: number;
  tmdbId?: number;
  imdbId?: string | null;
  expectedDurationMin?: number;
}

export interface VerificationEvaluation {
  status: VerificationStatus;
  badgeLabel: string;
  headline: string;
  summary: string;
  matchBasisLabel: string;
  upstreamTitleLabel: string;
  episodeCheckLabel: string;
  episodeMismatch: boolean;
  expectedDurationLabel: string;
  actualDurationLabel: string;
  durationCheckLabel: string;
  durationStatus: 'ok' | 'mismatch' | 'pending' | 'unknown';
}

export interface LabeledAlias {
  label: string;
  text: string;
}

const NOISE_REGEX =
  /\((?:uncensored|censored|sub|dub|tv|ova|ona|special|hd|raw)\)|\[(?:uncensored|censored|sub|dub)\]/gi;
const SUFFIX_NOISE_REGEX =
  /\b(?:the animation|uncensored|censored|episode\s*\d+|ep\s*\d+|season\s*\d+)\b/gi;

export function normalizeTitleText(raw?: string | null, stripNoise = false): string {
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

function getBigrams(str: string): Map<string, number> {
  const compact = str.replace(/\s+/g, '');
  const map = new Map<string, number>();
  if (compact.length < 2) {
    if (compact.length === 1) map.set(compact, 1);
    return map;
  }
  for (let i = 0; i < compact.length - 1; i++) {
    const bg = compact.slice(i, i + 2);
    map.set(bg, (map.get(bg) ?? 0) + 1);
  }
  return map;
}

export function computeTitleSimilarityPct(aRaw?: string | null, bRaw?: string | null): number {
  const pairScores: number[] = [];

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
      const cB = bgB.get(bg) ?? 0;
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

export function buildExpectedAliases(params: {
  title: string;
  englishTitle?: string;
  romajiTitle?: string;
  nativeTitle?: string;
  synonyms?: string[];
}): LabeledAlias[] {
  const candidates: LabeledAlias[] = [];
  const pushUnique = (label: string, text?: string | null) => {
    const clean = (text || '').trim();
    if (!clean) return;
    const norm = normalizeTitleText(clean, false);
    if (!norm) return;
    if (candidates.some((c) => normalizeTitleText(c.text, false) === norm)) return;
    candidates.push({ label, text: clean });
  };

  pushUnique('English', params.englishTitle);
  pushUnique('Romaji', params.romajiTitle);
  pushUnique('Native', params.nativeTitle);
  pushUnique('Title', params.title);
  for (const syn of params.synonyms || []) {
    pushUnique('Alias', syn);
  }
  return candidates;
}

export function scoreCandidateTitlesAgainstAliases(
  candidateTexts: (string | null | undefined)[],
  expectedAliases: LabeledAlias[]
): { score: number; matchedAliasLabel: string; candidateUsed: string } {
  let bestScore = 0;
  let matchedAliasLabel = expectedAliases[0]?.label || 'Title';
  let candidateUsed = '';

  for (const cand of candidateTexts) {
    const cleanCand = (cand || '').trim();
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

export function slugToReadableTitle(slug: string): string {
  return slug
    .replace(/-episode-\d+.*$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatMinutesOrDuration(seconds?: number | null): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return 'Unknown';
  const totalSec = Math.round(seconds);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) return `${hrs}h ${mins}m ${String(secs).padStart(2, '0')}s`;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export function evaluateStreamVerification(
  meta: StreamVerificationSourceMeta | undefined,
  expected: PlaybackVerificationContext,
  liveDurationSec: number
): VerificationEvaluation {
  const matchedBy: MatchMethod = meta?.matchedBy ?? 'unverified';
  const similarity = typeof meta?.similarityPct === 'number' ? meta.similarityPct : undefined;

  const hasExpectedDuration =
    typeof expected.expectedDurationMin === 'number' && expected.expectedDurationMin > 0;
  const hasActualDuration =
    typeof liveDurationSec === 'number' &&
    Number.isFinite(liveDurationSec) &&
    liveDurationSec > 5;

  const expectedDurationLabel = hasExpectedDuration
    ? `~${Math.round(expected.expectedDurationMin!)} min`
    : 'Not in catalog';
  const actualDurationLabel = hasActualDuration
    ? formatMinutesOrDuration(liveDurationSec)
    : 'Loading...';

  let durationStatus: VerificationEvaluation['durationStatus'] = 'unknown';
  let durationCheckLabel = 'No catalog runtime to compare';

  if (hasActualDuration && liveDurationSec < 90 && (!hasExpectedDuration || expected.expectedDurationMin! >= 8)) {
    durationStatus = 'mismatch';
    durationCheckLabel = `Too short (${formatMinutesOrDuration(liveDurationSec)}) — likely a clip or promo`;
  } else if (hasExpectedDuration && hasActualDuration) {
    const expectedSec = expected.expectedDurationMin! * 60;
    const diffMin = Math.abs(liveDurationSec - expectedSec) / 60;
    const ratio = liveDurationSec / expectedSec;
    const ok =
      expected.expectedDurationMin! <= 45
        ? diffMin <= 14 || (ratio >= 0.5 && ratio <= 1.7)
        : diffMin <= 24 || (ratio >= 0.65 && ratio <= 1.48);
    durationStatus = ok ? 'ok' : 'mismatch';
    durationCheckLabel = ok
      ? `Within tolerance (${formatMinutesOrDuration(liveDurationSec)} vs ${expectedDurationLabel})`
      : `Mismatch (${formatMinutesOrDuration(liveDurationSec)} vs ${expectedDurationLabel})`;
  } else if (!hasActualDuration) {
    durationStatus = hasExpectedDuration ? 'pending' : 'unknown';
    durationCheckLabel = hasExpectedDuration
      ? `Waiting for stream duration (expecting ${expectedDurationLabel})`
      : 'Waiting for stream duration';
  } else {
    durationStatus = 'unknown';
    durationCheckLabel = `Loaded ${formatMinutesOrDuration(liveDurationSec)} (no catalog runtime)`;
  }

  const expectedEp = expected.mediaType === 'tv' ? expected.episode ?? 1 : null;
  const upstreamEp = typeof meta?.upstreamEpisode === 'number' ? meta.upstreamEpisode : null;
  const episodeMismatch = Boolean(expectedEp && upstreamEp && expectedEp !== upstreamEp);
  const episodeCheckLabel = expectedEp
    ? upstreamEp
      ? episodeMismatch
        ? `Requested E${expectedEp} • Server sent E${upstreamEp}`
        : `Requested E${expectedEp} • Matched E${upstreamEp}`
      : `Requested E${expectedEp} • Not returned by server`
    : 'Feature / Movie';

  const idPrefix = meta?.idType ? `${meta.idType.toUpperCase()}${meta.matchedId ? ` #${meta.matchedId}` : ''}` : 'Catalog ID';
  const aliasTag = meta?.matchedAliasLabel ? `${meta.matchedAliasLabel} ` : '';
  let matchBasisLabel = 'Unverified source';
  switch (matchedBy) {
    case 'id':
      matchBasisLabel =
        similarity !== undefined
          ? `${idPrefix} + ${aliasTag}Title (${similarity}%)`
          : `${idPrefix} match`;
      break;
    case 'tmdb_id':
      matchBasisLabel = `${idPrefix} (lookup by ID only)`;
      break;
    case 'alias_exact':
      matchBasisLabel = `${aliasTag}Title match (${similarity ?? 100}%)`;
      break;
    case 'alias_fuzzy':
      matchBasisLabel = `${aliasTag}Partial title match (${similarity ?? 0}%)`;
      break;
    case 'fallback_first':
      matchBasisLabel = `Low title match (${similarity ?? 0}%) — unconfirmed fallback`;
      break;
    case 'unverified':
      matchBasisLabel = 'No verification metadata returned';
      break;
  }

  const upstreamTitleLabel =
    meta?.upstreamTitle?.trim() ||
    (matchedBy === 'tmdb_id'
      ? `Resolved via TMDB #${meta?.matchedId || expected.tmdbId || '?'} (CDN omits title)`
      : 'Not provided by upstream server');

  const isLowTitleScore = typeof similarity === 'number' && similarity < 70;
  const hasMismatch =
    episodeMismatch ||
    durationStatus === 'mismatch' ||
    matchedBy === 'fallback_first' ||
    isLowTitleScore;

  let status: VerificationStatus = 'partial';
  if (hasMismatch) {
    status = 'mismatch';
  } else if (
    matchedBy === 'id' &&
    durationStatus !== 'pending'
  ) {
    status = 'verified';
  } else if (
    matchedBy === 'tmdb_id' &&
    durationStatus === 'ok'
  ) {
    status = 'verified';
  } else if (
    matchedBy === 'alias_exact' &&
    (similarity ?? 0) >= 88 &&
    (durationStatus === 'ok' || (!hasExpectedDuration && !episodeMismatch))
  ) {
    status = 'verified';
  }

  let badgeLabel = 'Title Match';
  if (status === 'verified') {
    badgeLabel = 'Verified';
  } else if (status === 'mismatch') {
    badgeLabel = 'Mismatch';
  } else if (matchedBy === 'tmdb_id' || matchedBy === 'id') {
    badgeLabel = durationStatus === 'pending' ? 'Checking' : 'ID Match';
  } else if (matchedBy === 'unverified') {
    badgeLabel = 'Unverified';
  }

  let headline = 'Matched by Title Alias';
  let summary =
    'This mirror matched by name rather than a catalog ID. Check the matched title and runtime below.';

  if (status === 'verified') {
    headline = 'Verified Match';
    summary =
      matchedBy === 'tmdb_id'
        ? `TMDB ID #${meta?.matchedId || expected.tmdbId || ''} matched and loaded video duration agrees with expected runtime.`
        : durationStatus === 'ok'
          ? 'Upstream identity and live video duration both match the title you selected.'
          : 'Upstream ID/title matches the exact show you selected.';
  } else if (status === 'mismatch') {
    headline = 'Possible Wrong Video';
    if (episodeMismatch) {
      summary = `You asked for Episode ${expectedEp}, but the upstream page reports Episode ${upstreamEp}. Try switching mirrors below.`;
    } else if (durationStatus === 'mismatch') {
      summary = `Loaded duration (${actualDurationLabel}) differs sharply from expected runtime (${expectedDurationLabel}). Try switching mirrors below.`;
    } else {
      summary =
        'Upstream search result scored low against both English and Japanese names for this title. Try switching mirrors below.';
    }
  } else if (matchedBy === 'tmdb_id' || matchedBy === 'id') {
    headline = durationStatus === 'pending' ? 'Checking Stream Runtime...' : 'ID Matched (Runtime Unchecked)';
    summary =
      'Resolved by catalog ID. Waiting for video duration or missing catalog runtime to finish verification.';
  }

  return {
    status,
    badgeLabel,
    headline,
    summary,
    matchBasisLabel,
    upstreamTitleLabel,
    episodeCheckLabel,
    episodeMismatch,
    expectedDurationLabel,
    actualDurationLabel,
    durationCheckLabel,
    durationStatus,
  };
}
