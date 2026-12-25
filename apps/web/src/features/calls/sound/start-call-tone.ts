import { ignoreRejection } from '@zgeoff/std';

// A soft tone every 2 seconds until the returned function runs. It stays on the speaker, and the speech
// service never hears it.
export function startCallTone(): () => void {
  if (typeof AudioContext === 'undefined') {
    return () => {};
  }

  const audio = new AudioContext();

  const ring = () => {
    if (audio.state !== 'running') {
      return;
    }

    const start = audio.currentTime;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();

    oscillator.frequency.value = 392;

    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.025, start + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.4);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.42);
  };

  ring();

  const interval = setInterval(ring, 2200);

  return () => {
    clearInterval(interval);

    ignoreRejection(
      audio.close(),
      'the tone has stopped, so its audio context has nothing left to play',
    );
  };
}
