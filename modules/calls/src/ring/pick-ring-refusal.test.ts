import { expect, test } from 'bun:test';
import { pickRingRefusal } from './pick-ring-refusal';

test.each([
  {
    name: 'nothing stops it',
    facts: {},
    stop: null,
  },
  {
    name: 'do not disturb is on, before every other refusal',
    facts: { isDoNotDisturbOn: true, isQuietHeld: true, isCallRunning: true, deviceCount: 0 },
    stop: { kind: 'refused', refusal: 'do_not_disturb' },
  },
  {
    name: 'the quiet hours hold it, before a running call',
    facts: { isQuietHeld: true, isCallRunning: true, deviceCount: 0 },
    stop: { kind: 'refused', refusal: 'quiet_hours' },
  },
  {
    name: 'a call runs, before a missing device',
    facts: { isCallRunning: true, deviceCount: 0 },
    stop: { kind: 'refused', refusal: 'call_running' },
  },
  {
    name: 'no device holds a push subscription',
    facts: { deviceCount: 0 },
    stop: { kind: 'refused', refusal: 'no_device' },
  },
  {
    name: 'nixie rang 3 times in the last hour',
    facts: { recentRings: 3 },
    stop: {
      kind: 'failed',
      message:
        'You rang 3 times in the last hour, the most you can in an hour. Send a message instead.',
    },
  },
  {
    name: 'nixie rang 5 times in the last hour, where the config allows 5',
    facts: { recentRings: 5, ringsPerHour: 5 },
    stop: {
      kind: 'failed',
      message:
        'You rang 5 times in the last hour, the most you can in an hour. Send a message instead.',
    },
  },
  {
    name: 'nixie rang 3 times in the last hour, where the config allows 4',
    facts: { recentRings: 3, ringsPerHour: 4 },
    stop: null,
  },
  {
    name: 'nixie rang 2 times in the last hour',
    facts: { recentRings: 2 },
    stop: null,
  },
  {
    name: 'voice has no price',
    facts: { pricePerMinuteMicros: null },
    stop: {
      kind: 'failed',
      message:
        'Calls cannot start until voice/voice.yaml sets price_per_minute. Send a message instead.',
    },
  },
  {
    name: 'a call budget has no room for a minute',
    facts: { budgets: [{ spentMicros: 4_990_000, limitMicros: 5_000_000 }] },
    stop: {
      kind: 'failed',
      message: 'The call budget has no room for a minute. Send a message instead.',
    },
  },
  {
    name: 'no speech layer is wired',
    facts: { hasSpeechLayer: false },
    stop: {
      kind: 'failed',
      message: 'Calls cannot connect, because no speech service is set up. Send a message instead.',
    },
  },
] as const)('#pickRingRefusal answers when $name', (row) => {
  const stop = pickRingRefusal({
    isDoNotDisturbOn: false,
    isQuietHeld: false,
    deviceCount: 2,
    recentRings: 0,
    ringsPerHour: 3,
    isVoiceOn: true,
    hasSpeechLayer: true,
    pricePerMinuteMicros: 50_000,
    isCallRunning: false,
    budgets: [{ spentMicros: 0, limitMicros: 5_000_000 }],
    ...row.facts,
  });

  expect(stop).toStrictEqual(row.stop);
});
