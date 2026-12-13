// Each observation spans 20 ms. Look for a changing envelope above the room
// level. A fan starting up can be loud but stay steady across adjacent frames.
function repeatingPeak(levels) {
  // Match two cycles of a pulsing noise. A long, even vowel has no peaks.
  for (let period = 2; period <= levels.length / 2; period++) {
    const span = Math.max(8, period);
    if (span + period > levels.length) continue;
    let high = 0,
      low = Infinity,
      error = 0;
    for (let i = levels.length - span; i < levels.length; i++) {
      high = Math.max(high, levels[i]);
      low = Math.min(low, levels[i]);
      error = Math.max(error, Math.abs(levels[i] - levels[i - period]));
    }
    if (low > 35 && high > low * 2 && error < high * 0.12) return high;
  }
  return 0;
}

// A short vowel can finish before the grace period. Look for repeating cycles in
// the loud frames only. Equal levels alone cannot distinguish it from a bump.
function hasPitch(samples) {
  if (!samples) return false;
  let crossings = 0;
  for (let i = 1; i < samples.length; i++) if (samples[i - 1] <= 0 && samples[i] > 0) crossings++;
  if (crossings < 2) return false;
  for (let lag = 60; lag <= 360; lag += 3) {
    let left = 0,
      right = 0,
      product = 0;
    for (let i = lag; i < samples.length; i += 3) {
      const a = samples[i],
        b = samples[i - lag];
      left += a * a;
      right += b * b;
      product += a * b;
    }
    if (product > 0 && product * product > 0.64 * left * right) return true;
  }
  return false;
}

export function createInterruptDetector(room = []) {
  const sorted = room.filter((level) => level > 0).sort((a, b) => a - b);
  let floor = Math.max(35, sorted[Math.floor(sorted.length / 2)] ?? 0);
  let low = Infinity;
  let high = 0;
  let strong = 0;
  let changing = false;
  let gaps = 0;
  let hold = 0;
  let pause = 0;
  let cooldown = 0;
  let overlap = 0;
  let voiced = 0;
  let speechFrames = 0;
  let lastPeak = 0;
  let lastQuiet = 0;
  const levels = [];

  function resetBurst() {
    strong = 0;
    low = Infinity;
    high = 0;
    changing = false;
  }

  return {
    observe(level, playing, samples) {
      if (level === null) {
        resetBurst();
        gaps = hold = pause = cooldown = overlap = voiced = 0;
        lastPeak = lastQuiet = levels.length = 0;
        return { detected: false, gain: 1, pending: false, claim: false };
      }
      levels.push(level);
      if (levels.length > 120) levels.shift();
      if (repeatingPeak(levels)) {
        hold = pause = overlap = voiced = lastPeak = 0;
        resetBurst();
        return { detected: false, gain: 1, pending: false, claim: false };
      }
      const loud = level > Math.max(105, floor * 1.35);
      if (loud) {
        if (lastPeak && lastQuiet > 0 && lastQuiet <= 2) {
          low = Math.min(lastPeak, level);
          high = Math.max(lastPeak, level);
          strong = 1;
        }
        lastQuiet = 0;
        lastPeak = level;
        low = Math.min(low, level);
        high = Math.max(high, level);
        strong++;
        changing ||= high > low * 1.55;
        if (strong >= 8) {
          if (!changing && !hold) floor = (low + high) / 2;
          resetBurst();
        }
      } else {
        lastQuiet++;
        floor += (Math.max(35, level) - floor) * (level < floor ? 0.25 : 0.035);
        resetBurst();
      }
      const speech =
        strong >= 2 && (changing || hold > 0 || (high >= floor * 1.55 && low < floor * 1.5));
      if (speech) hold = 13;
      else if (hold > 0) hold--;
      if (!playing) pause = cooldown = 0;
      if (cooldown > 0) cooldown--;
      if (pause > 0) pause--;
      // Count 20 ms frames separately from the hold that bridges syllables.
      if (!playing || cooldown > 0) {
        overlap = voiced = gaps = 0;
      } else if (speech || overlap) {
        if (!overlap) speechFrames = 0;
        overlap++;
        if (speech) speechFrames++;
        if (voiced < 4 && loud && hasPitch(samples)) voiced++;
        gaps = speech ? 0 : gaps + 1;
        // A brief swell in a continuous tone can match pitch but only trip the level check once.
        if (gaps >= 4 && (voiced < 4 || speechFrames < 2)) overlap = voiced = gaps = 0;
      } else {
        // Level changes can lag the start of a vowel. Keep consecutive pitched frames.
        voiced = loud && hasPitch(samples) ? Math.min(4, voiced + 1) : 0;
      }
      if (overlap >= 23 && !loud && voiced < 4) overlap = voiced = gaps = 0;
      if (overlap >= 23) {
        pause = 50;
        cooldown = 90;
      }
      const gain = pause > 0 || overlap >= 15 ? 0 : overlap >= 5 ? 0.55 : 1;
      return {
        detected: hold > 0,
        gain,
        pending: overlap > 0 && pause === 0,
        claim: overlap === 23,
      };
    },
  };
}
