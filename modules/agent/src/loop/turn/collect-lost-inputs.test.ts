import { expect, test } from 'bun:test';
import { collectLostInputs } from './collect-lost-inputs.ts';
import type { MessageInput } from './collect-lost-inputs.ts';

function setupTest() {
  return {
    build: (seq: number, messageID: string, erased: boolean): MessageInput => ({
      kind: 'input',
      wake: false,
      seq,
      eventID: `e-${String(seq)}`,
      atMs: 1,
      erased,
      turnID: 't-1',
      messageID,
      source: { type: 'message', id: messageID },
      sentAtMs: 1,
      zone: 'UTC',
    }),
  };
}

test('it picks each input that lost its words, by the newest copy of its message', () => {
  const ctx = setupTest();
  const newest = ctx.build(3, 'm-1', true);

  expect(
    collectLostInputs([ctx.build(1, 'm-1', true), ctx.build(2, 'm-2', false), newest]),
  ).toStrictEqual([newest]);
});

test('it leaves out an input whose message the turn has kept again', () => {
  const ctx = setupTest();

  expect(collectLostInputs([ctx.build(1, 'm-1', true), ctx.build(2, 'm-1', false)])).toStrictEqual(
    [],
  );
});
