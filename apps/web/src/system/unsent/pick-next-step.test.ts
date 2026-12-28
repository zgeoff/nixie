import { expect, test } from 'bun:test';
import { parseUnsentMessage } from './parse-unsent-message.ts';
import { pickNextStep } from './pick-next-step.ts';

test.each([
  { name: 'asks nixie first about a message it was not asked about', id: 'unknown', kind: 'look' },
  { name: 'posts one that nixie never began', id: 'known', kind: 'post' },
])('it $name', (row) => {
  const message = parseUnsentMessage(
    JSON.stringify({
      clientActionID: row.id,
      operation: 'conversation.post',
      text: 'Water the ferns.',
      sessionID: 'session-1',
      writtenAtMs: 1_000_000,
    }),
  );

  expect(
    pickNextStep(
      [message].filter((kept) => kept !== null),
      {
        sessionID: 'session-1',
        nowMs: 1_000_000,
        looked: new Set(['known']),
      },
    ),
  ).toMatchObject({ kind: row.kind, message: { clientActionID: row.id } });
});

test('it uploads a file that nixie has not got before it posts the message', () => {
  const message = parseUnsentMessage(
    JSON.stringify({
      clientActionID: 'press-1',
      operation: 'conversation.post',
      text: 'What is this?',
      sessionID: 'session-1',
      writtenAtMs: 1_000_000,
      files: [{ name: 'leaf.png', mediaType: 'image/png', uploadedAs: null }],
    }),
  );

  expect(
    pickNextStep(
      [message].filter((kept) => kept !== null),
      {
        sessionID: 'session-1',
        nowMs: 1_000_000,
        looked: new Set(['press-1']),
      },
    ),
  ).toMatchObject({ kind: 'upload' });
});

test('it waits for the first message that tries again later, so none overtakes it', () => {
  const messages = ['press-1', 'press-2'].map((clientActionID, index) =>
    parseUnsentMessage(
      JSON.stringify({
        clientActionID,
        operation: 'conversation.post',
        text: 'Water the ferns.',
        sessionID: 'session-1',
        writtenAtMs: 1_000_000,
        retryAtMs: index === 0 ? 1_002_000 : null,
      }),
    ),
  );

  expect(
    pickNextStep(
      messages.filter((message) => message !== null),
      { sessionID: 'session-1', nowMs: 1_000_000, looked: new Set(['press-1', 'press-2']) },
    ),
  ).toStrictEqual({ kind: 'wait', untilMs: 1_002_000 });
});

test('it passes over a message that waits for you, and has nothing to do with none', () => {
  const held = parseUnsentMessage(
    JSON.stringify({
      clientActionID: 'press-1',
      operation: 'conversation.post',
      text: 'Ferns.',
      sessionID: 'session-2',
      writtenAtMs: 1_000_000,
    }),
  );

  const next = parseUnsentMessage(
    JSON.stringify({
      clientActionID: 'press-2',
      operation: 'conversation.post',
      text: 'Moss.',
      sessionID: 'session-1',
      writtenAtMs: 1_000_000,
    }),
  );

  const view = { sessionID: 'session-1', nowMs: 1_000_000, looked: new Set(['press-2']) };
  const messages = [held, next].filter((message) => message !== null);

  expect([pickNextStep(messages, view), pickNextStep([], view)]).toStrictEqual([
    { kind: 'post', message: expect.objectContaining({ clientActionID: 'press-2' }) },
    { kind: 'none' },
  ]);
});

test.each([
  { approvalMs: 1_001_000, postMs: 1_002_000, untilMs: 1_001_000 },
  { approvalMs: 1_004_000, postMs: 1_002_000, untilMs: 1_002_000 },
])('it waits until $untilMs for the earlier approval lookup or post', (row) => {
  const messages = [
    {
      clientActionID: 'press-1',
      refusal: { kind: 'asked', reason: 'It waits.' },
      retryAtMs: row.approvalMs,
    },
    { clientActionID: 'press-2', retryAtMs: row.postMs },
  ]
    .map((message) =>
      parseUnsentMessage(
        JSON.stringify({
          operation: 'conversation.post',
          text: 'Route',
          sessionID: 'session-1',
          writtenAtMs: 1_000_000,
          ...message,
        }),
      ),
    )
    .filter((message) => message !== null);

  expect(
    pickNextStep(messages, { sessionID: 'session-1', nowMs: 1_000_000, looked: new Set() }),
  ).toStrictEqual({ kind: 'wait', untilMs: row.untilMs });
});

test('it asks nixie once about a message that waits for you, before the wait for another', () => {
  const messages = [
    { clientActionID: 'press-1', refusal: { kind: 'asked', reason: 'It waits.' } },
    { clientActionID: 'press-2', retryAtMs: 1_002_000 },
  ]
    .map((message) =>
      parseUnsentMessage(
        JSON.stringify({
          operation: 'conversation.post',
          text: 'Water the ferns.',
          sessionID: 'session-1',
          writtenAtMs: 1_000_000,
          ...message,
        }),
      ),
    )
    .filter((message) => message !== null);

  const view = { sessionID: 'session-1', nowMs: 1_000_000 };

  expect([
    pickNextStep(messages, { ...view, looked: new Set() }),
    pickNextStep(messages, { ...view, looked: new Set(['press-1']) }),
  ]).toStrictEqual([
    { kind: 'look', message: expect.objectContaining({ clientActionID: 'press-1' }) },
    { kind: 'wait', untilMs: 1_002_000 },
  ]);
});
