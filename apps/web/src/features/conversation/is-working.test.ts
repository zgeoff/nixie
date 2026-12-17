import { expect, test } from 'bun:test';
import { isWorking } from './is-working.ts';
import { buildMockMessage } from './test-utils/build-mock-message.ts';

test('it shows nixie working while a turn runs', () => {
  expect(
    isWorking({
      messages: [],
      turn: { turnID: 'turn-1', text: '', calls: [] },
      endedTurns: [],
      hasPendingSend: false,
      sentMessageID: null,
      youID: 'actor-owner',
    }),
  ).toBeTrue();
});

test('it shows nixie working while a send is on its way', () => {
  expect(
    isWorking({
      messages: [],
      turn: null,
      endedTurns: [],
      hasPendingSend: true,
      sentMessageID: null,
      youID: 'actor-owner',
    }),
  ).toBeTrue();
});

test('it shows nixie working on a sent message that no reply or ended turn follows', () => {
  expect(
    isWorking({
      messages: [buildMockMessage({ text: 'Hi' })],
      turn: null,
      endedTurns: [],
      hasPendingSend: false,
      sentMessageID: 'msg-1',
      youID: 'actor-owner',
    }),
  ).toBeTrue();
});

test('it stops showing nixie working once a reply follows the sent message', () => {
  expect(
    isWorking({
      messages: [
        buildMockMessage({ text: 'Hi' }),
        buildMockMessage({
          messageID: 'msg-2',
          author: { kind: 'actor', actorID: 'actor-assistant' },
          text: 'Hello',
        }),
      ],
      turn: null,
      endedTurns: [],
      hasPendingSend: false,
      sentMessageID: 'msg-1',
      youID: 'actor-owner',
    }),
  ).toBeFalse();
});

test('it stops showing nixie working once a turn ends after the sent message with no reply', () => {
  expect(
    isWorking({
      messages: [buildMockMessage({ text: 'Hi' })],
      turn: null,
      endedTurns: [{ turnID: 'turn-1', outcome: 'failed', calls: [], afterMessageID: 'msg-1' }],
      hasPendingSend: false,
      sentMessageID: 'msg-1',
      youID: 'actor-owner',
    }),
  ).toBeFalse();
});

test('it shows nothing working for an unanswered message sent before the page loaded', () => {
  expect(
    isWorking({
      messages: [buildMockMessage({ text: 'Hi' })],
      turn: null,
      endedTurns: [],
      hasPendingSend: false,
      sentMessageID: null,
      youID: 'actor-owner',
    }),
  ).toBeFalse();
});
