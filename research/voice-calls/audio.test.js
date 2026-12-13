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
      const output = new Float32Array(samples.length);
      audio.process([[Float32Array.from(samples, (value) => value / 32768)]], [[output]]);
      return output.at(-1);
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

test('a brief noise dips the volume without taking the turn or losing audio', async () => {
  await withProcessor(({ send, render, signals, room, frames }) => {
    send('response');
    send(new Int16Array(48000).fill(8192).buffer);
    send('finished');
    const levels = [1700, 3200, 4400, 2600, 4000, 2400, 3100, 2200, 1800];
    const gains = levels.map((level) => render(new Int16Array(480).fill(level)) * 4);
    for (let i = 0; i < 30; i++) gains.push(render(room) * 4);
    expect(gains.slice(0, 4)).toEqual([1, 1, 1, 1]);
    expect(Math.min(...gains)).toBeLessThan(1);
    expect(Math.min(...gains)).toBeGreaterThan(0);
    expect(gains.at(-1)).toBe(1);
    expect(signals).not.toContain('overlap');
    expect(signals).not.toContain('paused');
    expect(frames.slice(3, 12).map((f) => f[0])).toEqual(levels);
  });
});
test('sustained speech fades before the browser claims one turn', async () => {
  await withProcessor(({ send, render, signals }) => {
    send('response');
    send(new Int16Array(48000).fill(8192).buffer);
    const gain = Array.from(
      { length: 22 },
      (_, i) => render(new Int16Array(480).fill([1900, 3400, 3800, 2700][i % 4])) * 4,
    );
    expect(signals).not.toContain('overlap');
    expect(gain[13]).toBeGreaterThan(0);
    expect(gain[19]).toBeLessThan(gain[13]);
    for (let i = 0; i < 5; i++) render(new Int16Array(480).fill(3000));
    expect(signals.filter((s) => s === 'overlap')).toHaveLength(1);
  });
});

function vowel(level) {
  return Int16Array.from({ length: 480 }, (_, i) =>
    Math.round(level * 1.4 * Math.sin((2 * Math.PI * 200 * i) / 24000)),
  );
}

test('a short interruption claims one turn even after the server finishes generating the story', async () => {
  await withProcessor(({ send, render, signals, room }) => {
    send('response');
    send(new Int16Array(48000).fill(2000).buffer);
    send('finished');
    for (const level of [1700, 3200, 4400, 2600, 4000, 2400, 3100]) render(vowel(level));
    expect(signals).not.toContain('overlap');
    for (let i = 0; i < 19; i++) render(room);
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
    for (const level of [1800, 3500, 3800, 3600, 3500, 2100]) render(vowel(level));
    for (let i = 0; i < 20; i++) render(room);
    expect(signals).toContain('overlap');
    expect(signals).not.toContain('drained');
    send('heard');
    for (let i = 0; i < 30; i++) render(room);
    expect(signals).toContain('quiet');
  });
});
