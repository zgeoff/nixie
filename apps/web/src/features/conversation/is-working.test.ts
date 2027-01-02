import { expect, test } from 'bun:test';
import { isWorking } from './is-working.ts';
import { buildMockMessage } from './test-utils/build-mock-message.ts';
import type { Message } from './types.ts';

test('it shows nixie working while a turn runs', () => {
  expect(
    isWorking({
      messages: [],
      turn: { turnID: 'turn-1', text: '' },
      hasPendingSend: false,
      sentMessageID: null,
      youID: 'actor-owner',
      isPaused: false,
    }),
  ).toBeTrue();
});

test('it shows nixie working while a send is on its way', () => {
  expect(
    isWorking({
      messages: [],
      turn: null,
      hasPendingSend: true,
      sentMessageID: null,
      youID: 'actor-owner',
      isPaused: false,
    }),
  ).toBeTrue();
});

test('it shows nixie working on a sent message that no reply follows', () => {
  expect(
    isWorking({
      messages: [buildMockMessage({ text: 'Hi' })],
      turn: null,
      hasPendingSend: false,
      sentMessageID: 'msg-1',
      youID: 'actor-owner',
      isPaused: false,
    }),
  ).toBeTrue();
});

test.each<{ readonly from: string; readonly reply: Message }>([
  {
    from: 'an actor',
    reply: buildMockMessage({
      messageID: 'msg-2',
      author: { kind: 'actor', actorID: 'actor-assistant' },
    }),
  },
  {
    from: 'a sender',
    reply: {
      messageID: 'msg-2',
      atMs: 1_800_000_001_000,
      author: { kind: 'sender', sender: 'assistant' },
      state: 'present',
      text: 'Hello',
    },
  },
])('it stops showing nixie working once a reply from $from follows the sent message', (row) => {
  expect(
    isWorking({
      messages: [buildMockMessage({ text: 'Hi' }), row.reply],
      turn: null,
      hasPendingSend: false,
      sentMessageID: 'msg-1',
      youID: 'actor-owner',
      isPaused: false,
    }),
  ).toBeFalse();
});

test('it shows nothing working for an unanswered message sent before the page loaded', () => {
  expect(
    isWorking({
      messages: [buildMockMessage({ text: 'Hi' })],
      turn: null,
      hasPendingSend: false,
      sentMessageID: null,
      youID: 'actor-owner',
      isPaused: false,
    }),
  ).toBeFalse();
});

test.each([
  { what: 'a send on its way', hasPendingSend: true, sentMessageID: null },
  { what: 'a sent message with no reply', hasPendingSend: false, sentMessageID: 'msg-1' },
])('it shows nothing working on $what while a pause holds the thread', (row) => {
  expect(
    isWorking({
      messages: [buildMockMessage({ text: 'Hi' })],
      turn: null,
      hasPendingSend: row.hasPendingSend,
      sentMessageID: row.sentMessageID,
      youID: 'actor-owner',
      isPaused: true,
    }),
  ).toBeFalse();
});

test('it shows nixie working on the turn that a pause lets finish', () => {
  expect(
    isWorking({
      messages: [],
      turn: { turnID: 'turn-1', text: '' },
      hasPendingSend: false,
      sentMessageID: null,
      youID: 'actor-owner',
      isPaused: true,
    }),
  ).toBeTrue();
});
