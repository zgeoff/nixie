export function createInterruptDetector(room = []) {
  const sorted = room.filter((level) => level > 0).toSorted((first, second) => first - second);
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
  let lastPeak = 0;
  let lastQuiet = 0;
  const levels = [];

  const resetBurst = () => {
    strong = 0;
    low = Infinity;
    high = 0;
    changing = false;
  };

  return {
    get threshold() {
      return Math.max(105, floor * 1.35);
    },
    observe(level, playing) {
      if (level === null) {
        resetBurst();
        gaps = 0;
        hold = 0;
        pause = 0;
        cooldown = 0;
        overlap = 0;
        lastPeak = 0;
        lastQuiet = 0;
        levels.length = 0;
        return { detected: false, gain: 1, claim: false };
      }
      levels.push(level);
      if (levels.length > 60) {
        levels.shift();
      }
      if (repeatingPeak(levels)) {
        hold = 0;
        pause = 0;
        overlap = 0;
        lastPeak = 0;
        resetBurst();
        return { detected: false, gain: 1, claim: false };
      }
      const loud = level > this.threshold;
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
          if (!changing && !hold) {
            floor = (low + high) / 2;
          }
          resetBurst();
        }
      } else {
        lastQuiet++;
        floor += (Math.max(35, level) - floor) * (level < floor ? 0.25 : 0.035);
        resetBurst();
      }
      const speech =
        strong >= 2 && (changing || hold > 0 || (high >= floor * 1.55 && low < floor * 1.5));
      if (speech) {
        hold = 13;
      } else if (hold > 0) {
        hold--;
      }
      if (playing && speech) {
        overlap++;
        gaps = 0;
      } else if (!playing || ++gaps >= 4) {
        overlap = 0;
      }
      if (!playing) {
        pause = 0;
      }
      if (cooldown > 0) {
        cooldown--;
      }
      if (pause > 0) {
        pause--;
      }
      if (overlap >= 10 && cooldown === 0) {
        pause = 50;
        cooldown = 90;
      }
      const levelGain = overlap >= 2 && cooldown === 0 ? 0.38 : 1;
      const gain = pause > 0 ? 0 : levelGain;

      // Only speech advances overlap. The hold bridges silence when waiting for a turn to end.
      const claim = speech && overlap === 5 && cooldown === 0;
      return { detected: hold > 0, gain, claim };
    },
  };
}

// Each observation spans 20 ms. Look for a changing envelope above the room
// level. A fan starting up can be loud but stay steady across adjacent frames.
function repeatingPeak(levels) {
  // Match two cycles of a pulsing noise. A long, even vowel has no peaks.
  for (let period = 2; period <= levels.length / 2; period++) {
    const span = Math.max(8, period);
    if (span + period > levels.length) {
      continue;
    }
    let high = 0;
    let low = Infinity;
    let error = 0;
    for (let index = levels.length - span; index < levels.length; index++) {
      high = Math.max(high, levels[index]);
      low = Math.min(low, levels[index]);
      error = Math.max(error, Math.abs(levels[index] - levels[index - period]));
    }
    if (low > 35 && high > low * 2 && error < high * 0.12) {
      return high;
    }
  }
  return 0;
}
