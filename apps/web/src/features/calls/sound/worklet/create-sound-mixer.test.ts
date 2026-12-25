import { expect, test } from 'bun:test';
import type { MixerNews } from './create-sound-mixer.ts';
import { createSoundMixer } from './create-sound-mixer.ts';

function setupTest() {
  const news: MixerNews[] = [];

  const mixer = createSoundMixer(24_000, (one) => {
    news.push(one);
  });

  // 20 ms of one level at the microphone, and what played meanwhile
  const mixFrame = (level: number): Float32Array => {
    const output = new Float32Array(480);

    mixer.mix(new Float32Array(480).fill(level), output);

    return output;
  };

  const mixFrames = (levels: readonly number[]): void => {
    for (const level of levels) {
      mixFrame(level);
    }
  };

  // It listens to the room for 300 ms before it takes part in a call.
  mixFrames(Array.from({ length: 15 }, () => 0.001));

  return {
    news,
    mixer,
    mixFrame,
    mixFrames,
    readFrames: () => news.filter((one) => one instanceof Int16Array),
    readNames: () => news.filter((one) => typeof one === 'string'),
  };
}

test('it says that it knows the room, and sends nothing before nixie is ready', () => {
  const ctx = setupTest();

  ctx.mixFrames([0.5, 0.5]);

  expect(ctx.news).toStrictEqual(['calibrated']);
});

test('it sends the microphone 60 ms late, so nixie hears of speech over a reply first', () => {
  const ctx = setupTest();

  ctx.mixer.receive('ready');
  ctx.mixFrames([0.5, 0, 0, 0]);

  expect(ctx.readFrames().map((frame) => frame[0])).toStrictEqual([0, 0, 0, 16_384]);
});

test('it sends silence while it is muted, and drops what waited to go out', () => {
  const ctx = setupTest();

  ctx.mixer.receive('ready');
  ctx.mixFrame(0.5);
  ctx.mixer.receive('mute');
  ctx.mixFrames([0.5, 0.5, 0.5, 0.5]);

  expect(ctx.readFrames().map((frame) => frame[0])).toStrictEqual([0, 0, 0, 0, 0]);
});

test('it plays what arrives, and says when a finished reply has played', () => {
  const ctx = setupTest();

  ctx.mixer.receive('ready');
  ctx.mixer.receive({ kind: 'response', reply: 7 });
  ctx.mixer.receive(new Int16Array(480).fill(8192).buffer);
  ctx.mixer.receive({ kind: 'finished', reply: 7 });

  const played = ctx.mixFrame(0);

  ctx.mixFrames(Array.from({ length: 12 }, () => 0));

  expect({
    played: played[100],
    drained: ctx.news.filter((one) => typeof one === 'object' && 'reply' in one),
  }).toStrictEqual({ played: 0.25, drained: [{ kind: 'drained', reply: 7 }] });
});

test('it says when you speak over a reply and when you stop, and lowers the reply', () => {
  const ctx = setupTest();

  ctx.mixer.receive('ready');
  ctx.mixer.receive({ kind: 'response', reply: 1 });
  ctx.mixer.receive(new Int16Array(24_000).fill(8192).buffer);
  ctx.mixFrames([0.02, 0.05, 0.03, 0.07, 0.04, 0.09, 0.05]);

  const lowered = ctx.mixFrame(0.06)[400] ?? 1;

  ctx.mixFrames(Array.from({ length: 30 }, () => 0.0005));

  expect({
    names: ctx.readNames().filter((name) => name === 'overlap' || name === 'quiet'),
    isLowered: lowered < 0.25,
  }).toStrictEqual({ names: ['overlap', 'quiet'], isLowered: true });
});

test('it drops the reply that you spoke over, and plays the next one whole', () => {
  const ctx = setupTest();

  ctx.mixer.receive('ready');
  ctx.mixer.receive({ kind: 'response', reply: 1 });
  ctx.mixer.receive(new Int16Array(24_000).fill(8192).buffer);
  ctx.mixFrame(0);
  ctx.mixer.receive('heard');
  ctx.mixer.receive({ kind: 'response', reply: 2 });
  ctx.mixer.receive(new Int16Array(480).fill(16_384).buffer);
  ctx.mixFrames([0, 0, 0, 0]);

  const fading = ctx.mixFrame(0);
  const next = ctx.mixFrame(0);

  expect({ isFaded: Math.max(...fading) < 0.25, next: Math.max(...next) }).toStrictEqual({
    isFaded: true,
    next: 0.5,
  });
});

test('it forgets what waits to play at a reset, and sends nothing until nixie is ready again', () => {
  const ctx = setupTest();

  ctx.mixer.receive('ready');
  ctx.mixer.receive(new Int16Array(24_000).fill(8192).buffer);
  ctx.mixer.receive('reset');

  const played = ctx.mixFrame(0.5);

  expect({ loudest: Math.max(...played), sent: ctx.readFrames() }).toStrictEqual({
    loudest: 0,
    sent: [],
  });
});
