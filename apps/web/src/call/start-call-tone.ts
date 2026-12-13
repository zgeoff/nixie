// The tone stays on the speaker. It is never mixed into the stream we send to speech.
export function startCallTone(kind: 'incoming' | 'outgoing'): () => void {
  if (typeof AudioContext === 'undefined') {
    return () => {};
  }

  const audio = new AudioContext();

  const incoming = kind === 'incoming';

  const ring = () => {
    if (audio.state !== 'running') {
      return;
    }

    const notes = incoming ? [523, 659, 784] : [392];

    for (const [index, frequency] of notes.entries()) {
      const start = audio.currentTime + index * 0.17;
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();

      oscillator.frequency.value = frequency;

      gain.gain.setValueAtTime(0, start);

      const volume = incoming ? 0.08 : 0.025;

      gain.gain.linearRampToValueAtTime(volume, start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.4);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.42);
    }
  };

  ring();

  const interval = setInterval(ring, 2200);

  return () => {
    clearInterval(interval);
    void audio.close();
  };
}
