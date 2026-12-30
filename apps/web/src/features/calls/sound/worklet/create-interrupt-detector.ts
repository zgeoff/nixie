import { sortValues } from '../../../../system/utils/sort-values.ts';

interface Observation {
  readonly detected: boolean;

  // How loud the reply may play: 1, or lower while you may be speaking over it.
  readonly gain: number;

  // Whether what is heard now counts as speech over the reply, once for each time.
  readonly claim: boolean;
}

export interface InterruptDetector {
  readonly readThreshold: () => number;

  // Takes the level of the next 20 ms, or null for a muted microphone.
  readonly observe: (level: number | null, isPlaying: boolean) => Observation;
}

interface Heard {
  floor: number;
  low: number;
  high: number;
  strong: number;
  isChanging: boolean;
  gaps: number;
  hold: number;
  pause: number;
  cooldown: number;
  overlap: number;
  lastPeak: number;
  lastQuiet: number;
}

const QUIETEST = 35;
const NOTHING: Observation = { detected: false, gain: 1, claim: false };

// Tells speech from the noise of a room, whose levels before the call it starts from.
export function createInterruptDetector(room: readonly number[]): InterruptDetector {
  const sorted = sortValues(
    room.filter((level) => level > 0),
    (first, second) => first - second,
  );

  const heard: Heard = {
    floor: Math.max(QUIETEST, sorted[Math.floor(sorted.length / 2)] ?? 0),
    low: Number.POSITIVE_INFINITY,
    high: 0,
    strong: 0,
    isChanging: false,
    gaps: 0,
    hold: 0,
    pause: 0,
    cooldown: 0,
    overlap: 0,
    lastPeak: 0,
    lastQuiet: 0,
  };

  const levels: number[] = [];
  const readThreshold = (): number => Math.max(105, heard.floor * 1.35);

  return {
    readThreshold,
    observe: (level, isPlaying) => {
      if (level === null) {
        resetBurst(heard);

        Object.assign(heard, { gaps: 0, cooldown: 0, lastQuiet: 0 });

        resetOverlap(heard);

        levels.length = 0;

        return NOTHING;
      }

      levels.push(level);

      if (levels.length > 60) {
        levels.shift();
      }

      if (hasRepeatingPeak(levels)) {
        resetOverlap(heard);
        resetBurst(heard);

        return NOTHING;
      }

      if (level > readThreshold()) {
        noteLoud(heard, level);
      } else {
        noteQuiet(heard, level);
      }

      return noteOverlap(heard, isSpeech(heard), isPlaying);
    },
  };
}

function resetBurst(heard: Heard): void {
  heard.strong = 0;
  heard.low = Number.POSITIVE_INFINITY;
  heard.high = 0;
  heard.isChanging = false;
}

function resetOverlap(heard: Heard): void {
  heard.hold = 0;
  heard.pause = 0;
  heard.overlap = 0;
  heard.lastPeak = 0;
}

// Whether the last levels repeat with a period, as a pulsing noise does. A long, even vowel has no peaks.
function hasRepeatingPeak(levels: readonly number[]): boolean {
  for (let period = 2; period <= levels.length / 2; period += 1) {
    const span = Math.max(8, period);

    if (span + period <= levels.length && isRepeating(levels, period, span)) {
      return true;
    }
  }

  return false;
}

function isRepeating(levels: readonly number[], period: number, span: number): boolean {
  let high = 0;
  let low = Number.POSITIVE_INFINITY;
  let error = 0;

  for (let index = levels.length - span; index < levels.length; index += 1) {
    const level = levels[index] ?? 0;

    high = Math.max(high, level);
    low = Math.min(low, level);
    error = Math.max(error, Math.abs(level - (levels[index - period] ?? 0)));
  }

  return low > QUIETEST && high > low * 2 && error < high * 0.12;
}

// Each observation spans 20 ms. Look for a changing envelope above the room level. A fan starting up
// can be loud but stay steady across adjacent frames.
function noteLoud(heard: Heard, level: number): void {
  if (heard.lastPeak > 0 && heard.lastQuiet > 0 && heard.lastQuiet <= 2) {
    heard.low = Math.min(heard.lastPeak, level);
    heard.high = Math.max(heard.lastPeak, level);
    heard.strong = 1;
  }

  heard.lastQuiet = 0;
  heard.lastPeak = level;
  heard.low = Math.min(heard.low, level);
  heard.high = Math.max(heard.high, level);
  heard.strong += 1;
  heard.isChanging ||= heard.high > heard.low * 1.55;

  if (heard.strong >= 8) {
    if (!heard.isChanging && heard.hold === 0) {
      heard.floor = (heard.low + heard.high) / 2;
    }

    resetBurst(heard);
  }
}

function noteQuiet(heard: Heard, level: number): void {
  heard.lastQuiet += 1;
  heard.floor += (Math.max(QUIETEST, level) - heard.floor) * (level < heard.floor ? 0.25 : 0.035);

  resetBurst(heard);
}

// Only speech advances the overlap. The hold bridges silence when waiting for a turn to end.
function noteOverlap(heard: Heard, isSpeaking: boolean, isPlaying: boolean): Observation {
  heard.hold = isSpeaking ? 13 : Math.max(0, heard.hold - 1);

  if (isPlaying && isSpeaking) {
    heard.overlap += 1;
    heard.gaps = 0;
  } else if (isPlaying) {
    heard.gaps += 1;
    heard.overlap = heard.gaps >= 4 ? 0 : heard.overlap;
  } else {
    heard.overlap = 0;
    heard.pause = 0;
  }

  heard.cooldown = Math.max(0, heard.cooldown - 1);
  heard.pause = Math.max(0, heard.pause - 1);

  if (heard.overlap >= 10 && heard.cooldown === 0) {
    heard.pause = 50;
    heard.cooldown = 90;
  }

  const lowered = heard.overlap >= 2 && heard.cooldown === 0 ? 0.38 : 1;

  return {
    detected: heard.hold > 0,
    gain: heard.pause > 0 ? 0 : lowered,
    claim: isSpeaking && heard.overlap === 5 && heard.cooldown === 0,
  };
}

function isSpeech(heard: Heard): boolean {
  return (
    heard.strong >= 2 &&
    (heard.isChanging ||
      heard.hold > 0 ||
      (heard.high >= heard.floor * 1.55 && heard.low < heard.floor * 1.5))
  );
}
