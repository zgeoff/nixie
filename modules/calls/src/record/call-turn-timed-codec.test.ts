import { expect, test } from 'bun:test';
import { callTurnTimedCodec } from './call-turn-timed-codec';

test('it round-trips a payload with no first audio', () => {
  const payload = {
    callID: 'c1',
    handOffID: 'h1',
    firstAudioMs: null,
    handOffWaitMs: 1200,
    cutOffByLayer: true,
    interruptedByYou: false,
  };

  expect(callTurnTimedCodec.decode(callTurnTimedCodec.encode(payload))).toStrictEqual(payload);
});

test('it round-trips its payload', () => {
  const payload = {
    callID: 'c1',
    handOffID: 'h1',
    firstAudioMs: 900,
    handOffWaitMs: 1200,
    cutOffByLayer: false,
    interruptedByYou: true,
  };

  expect(callTurnTimedCodec.decode(callTurnTimedCodec.encode(payload))).toStrictEqual(payload);
});
