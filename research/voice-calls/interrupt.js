// Pause after three strong 20 ms frames. Resume the queued audio if the speech
// service doesn't confirm the interruption. Give playback a chance to recover.
export function createInterruptDetector() {
  let strong = 0;
  let pausedUntil = 0;
  let rearmAt = 0;
  return {
    observe(level, now, playing) {
      strong = level > 450 && playing ? strong + 1 : 0;
      if (strong < 3 || now < rearmAt) return false;
      pausedUntil = now + 1.25;
      rearmAt = now + 2;
      return true;
    },
    isPaused(now) {
      return now < pausedUntil;
    },
  };
}
