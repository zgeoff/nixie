import { expect, test } from 'bun:test';

// Run the browser processor with a local message port. The spike has no browser globals in Bun.
test('a quiet frame reaches the relay intact before and during playback, and mute clears a partial frame', async () => {
  const frames = [];
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  try {
    globalThis.AudioWorkletProcessor = class {
      port = {};
    };
    globalThis.registerProcessor = () => {};
    globalThis.sampleRate = 24000;
    const { CallAudio } = await import('./audio.js');
    const audio = new CallAudio();
    audio.port.postMessage = (data) => {
      if (data instanceof ArrayBuffer) frames.push(new Int16Array(data));
    };
    const send = (data) => audio.port.onmessage({ data });
    function render(samples) {
      audio.process(
        [[Float32Array.from(samples, (value) => value / 32768)]],
        [[new Float32Array(samples.length)]],
      );
    }
    const room = new Int16Array(480).fill(800);
    for (let i = 0; i < 15; i++) render(room);
    expect(frames).toHaveLength(0);
    send('ready');
    const quiet = Int16Array.from(room, (_, i) => Math.round(90 * Math.sin(i / 12)));
    render(quiet);
    send(new Int16Array(960).fill(1000).buffer);
    render(quiet);
    const silence = new Int16Array(480);
    for (let i = 0; i < 3; i++) render(room);
    expect(frames).toEqual([silence, silence, silence, quiet, quiet]);
    render(quiet.slice(0, 128));
    send('mute');
    render(quiet.slice(128));
    expect(frames[5]).toEqual(silence);
    send('unmute');
    render(quiet);
    for (let i = 0; i < 3; i++) render(quiet);
    expect(frames.slice(6)).toEqual([silence, silence, silence, quiet]);
  } finally {
    for (const key of ['AudioWorkletProcessor', 'registerProcessor', 'sampleRate']) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
      else delete globalThis[key];
    }
  }
});
