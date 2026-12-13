import { expect, test } from 'bun:test';

// Run the browser processor with a local message port. The spike has no browser globals in Bun.
async function withProcessor(check) {
  const frames = [];
  const signals = [];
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
      else signals.push(data);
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
    check({ send, render, frames, signals, room });
  } finally {
    for (const key of ['AudioWorkletProcessor', 'registerProcessor', 'sampleRate']) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
      else delete globalThis[key];
    }
  }
}

test('the call log reports levels and playback decisions without samples', async () => {
  await withProcessor(({ send, render, signals, room }) => {
    send(new Int16Array(2400).fill(4000).buffer);
    render(room);
    render(room);
    send('mute');
    render(room);
    const levels = signals.filter((event) => typeof event === 'object');
    expect(levels[1]).toEqual({
      mic: 800,
      threshold: 1080,
      output: 4000,
      queued: 1,
      gain: 100,
      target: 100,
      detected: false,
    });
    expect(levels[2].mic).toBe(0);
  });
});

test('a quiet frame reaches the relay intact before and during playback, and mute clears a partial frame', async () => {
  await withProcessor(({ send, render, frames, room }) => {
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
  });
});

test('silence after a brief burst cannot turn a dip in volume into an interruption', async () => {
  await withProcessor(({ send, render, signals, room }) => {
    send('response');
    send(new Int16Array(24000).fill(3000).buffer);
    for (const level of [1500, 3300, 1900]) render(new Int16Array(480).fill(level));
    for (let i = 0; i < 30; i++) render(room);
    expect(signals.some((event) => event.target === 38)).toBeTrue();
    expect(signals.at(-1).gain).toBe(100);
    expect(signals).not.toContain('overlap');
    expect(signals).not.toContain('quiet');
  });
});

test('a short interruption claims one turn even after the server finishes generating the story', async () => {
  await withProcessor(({ send, render, signals, room }) => {
    send('response');
    send(new Int16Array(48000).fill(2000).buffer);
    send('finished');
    for (const level of [1700, 3200, 4400, 2600, 4000, 2400, 3100])
      render(new Int16Array(480).fill(level));
    expect(signals.filter((s) => s === 'overlap')).toHaveLength(1);
    send('heard');
    for (let i = 0; i < 40; i++) render(room);
    expect(signals.filter((s) => s === 'quiet')).toHaveLength(1);
    expect(signals).not.toContain('drained');
  });
});

test('natural playback completion releases manual detection once', async () => {
  await withProcessor(({ send, render, signals, room }) => {
    send('response');
    send(new Int16Array(4800).fill(2000).buffer);
    send('finished');
    for (let i = 0; i < 8; i++) render(room);
    expect(signals).not.toContain('drained');
    for (let i = 0; i < 15; i++) render(room);
    expect(signals.filter((s) => s === 'drained')).toHaveLength(1);
    expect(signals).not.toContain('overlap');
  });
});

test('speech over the final 40 ms of audio still claims the turn', async () => {
  await withProcessor(({ send, render, signals, room }) => {
    send('response');
    send(new Int16Array(960).fill(2000).buffer);
    send('finished');
    for (const level of [1800, 3500, 3800, 3600, 3500, 2100])
      render(new Int16Array(480).fill(level));
    expect(signals).toContain('overlap');
    expect(signals).not.toContain('drained');
    send('heard');
    for (let i = 0; i < 30; i++) render(room);
    expect(signals).toContain('quiet');
  });
});
