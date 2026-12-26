export interface VttCue {
  start: number;
  end: number;
  text: string;
}

function parseTimestamp(raw: string): number | null {
  const clean = raw.trim().replace(',', '.');
  const parts = clean.split(':');
  if (parts.length < 2 || parts.length > 3) return null;
  const sec = Number.parseFloat(parts[parts.length - 1]);
  const min = Number.parseInt(parts[parts.length - 2], 10);
  const hr = parts.length === 3 ? Number.parseInt(parts[0], 10) : 0;
  if ([sec, min, hr].some((n) => Number.isNaN(n))) return null;
  return hr * 3600 + min * 60 + sec;
}

function stripMarkup(text: string): string {
  return text
    .replace(/\{\\[^}]+\}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .trim();
}

function parseAssSubtitles(rawText: string): VttCue[] {
  const lines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  let startIdx = 1;
  let endIdx = 2;
  let textIdx = 9;
  const cues: VttCue[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (/^Format:/i.test(line)) {
      const cols = line
        .slice('Format:'.length)
        .split(',')
        .map((c) => c.trim().toLowerCase());
      const s = cols.indexOf('start');
      const e = cols.indexOf('end');
      const t = cols.indexOf('text');
      if (s !== -1) startIdx = s;
      if (e !== -1) endIdx = e;
      if (t !== -1) textIdx = t;
      continue;
    }

    if (!/^Dialogue:/i.test(line)) continue;
    const payload = line.slice('Dialogue:'.length).trimStart();
    const parts = payload.split(',');
    if (parts.length <= Math.max(startIdx, endIdx, textIdx)) continue;

    const start = parseTimestamp(parts[startIdx]);
    const end = parseTimestamp(parts[endIdx]);
    if (start === null || end === null || end <= start) continue;

    const dialogueRaw = parts.slice(textIdx).join(',');
    // Skip vector drawing events like {\p1}
    if (/\{\\[^}]*\bp[1-9]\b[^}]*\}/i.test(dialogueRaw)) continue;

    const normalized = dialogueRaw
      .replace(/\\N/g, '\n')
      .replace(/\\n/g, '\n')
      .replace(/\\h/g, ' ');
    const text = stripMarkup(normalized);
    if (!text) continue;

    cues.push({ start, end, text });
  }

  return cues.sort((a, b) => a.start - b.start);
}

/**
 * Parses WebVTT (.vtt), SubRip (.srt), or SubStation Alpha (.ass/.ssa) into sorted timed cues.
 */
export function parseWebVtt(subtitleText: string): VttCue[] {
  if (!subtitleText) return [];
  const cleanText = subtitleText.replace(/^\uFEFF/, '');
  if (/^\s*<!doctype|^\s*<html/i.test(cleanText)) return [];

  if (/^\[Script Info\]/im.test(cleanText) || /^Dialogue:\s*\d+,/im.test(cleanText)) {
    const assCues = parseAssSubtitles(cleanText);
    if (assCues.length > 0) return assCues;
  }

  const blocks = cleanText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split(/\n(?:[ \t]*\n)+/);
  const cues: VttCue[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trimEnd())
      .filter(Boolean);
    if (lines.length === 0) continue;

    const timingIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingIdx === -1) continue;

    const timingLine = lines[timingIdx];
    const [rawStart, rawEndPart] = timingLine.split('-->');
    if (!rawStart || !rawEndPart) continue;

    const rawEnd = rawEndPart.trim().split(/\s+/)[0];
    const start = parseTimestamp(rawStart);
    const end = parseTimestamp(rawEnd);
    if (start === null || end === null || end <= start) continue;

    const rawBody = lines.slice(timingIdx + 1).join('\n');
    const text = stripMarkup(rawBody);
    if (!text) continue;

    cues.push({ start, end, text });
  }

  return cues.sort((a, b) => a.start - b.start);
}

export const parseSubtitleText = parseWebVtt;

/**
 * Finds the active subtitle text for a playback timestamp (in seconds).
 */
export function findActiveCueText(cues: VttCue[], currentTimeSec: number): string {
  if (!cues.length || currentTimeSec < 0) return '';
  let lo = 0;
  let hi = cues.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const cue = cues[mid];
    if (currentTimeSec < cue.start) {
      hi = mid - 1;
    } else if (currentTimeSec > cue.end) {
      lo = mid + 1;
    } else {
      const active: string[] = [];
      let i = mid;
      while (i >= 0 && cues[i].end >= currentTimeSec) {
        if (cues[i].start <= currentTimeSec && !active.includes(cues[i].text)) {
          active.unshift(cues[i].text);
        }
        i--;
      }
      let j = mid + 1;
      while (j < cues.length && cues[j].start <= currentTimeSec) {
        if (cues[j].end >= currentTimeSec && !active.includes(cues[j].text)) {
          active.push(cues[j].text);
        }
        j++;
      }
      return active.join('\n');
    }
  }
  return '';
}
