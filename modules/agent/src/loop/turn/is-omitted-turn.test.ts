import { expect, test } from 'bun:test';
import type { SubjectRef } from '@heynixie/kernel';
import type { LoopRecord } from '../state/types.ts';
import { isOmittedTurn } from './is-omitted-turn.ts';

type RecordSpec = LoopRecord extends infer Item
  ? Item extends LoopRecord
    ? Omit<Item, 'seq' | 'eventID' | 'atMs' | 'erased'>
    : never
  : never;

function setupTest() {
  const source = { type: 'conversation.message', id: 'm-1' };

  return {
    // A thread's records in seq order, from short specs.
    build: (...specs: readonly RecordSpec[]): LoopRecord[] =>
      specs.map((spec, index) =>
        Object.assign(spec, {
          seq: index + 1,
          eventID: `e-${index + 1}`,
          atMs: index + 1,
          erased: false,
        }),
      ),
    wake: (): RecordSpec => ({ kind: 'input', turnID: 't-1', wake: true, key: 'clock-1' }),
    input: (): RecordSpec => ({
      kind: 'input',
      zone: 'UTC',
      turnID: 't-1',
      wake: false,
      messageID: 'm-1',
      source,
      sentAtMs: 1,
    }),
    answer: (
      requestID: string,
      toolUses: readonly string[],
      reply: SubjectRef | null = null,
    ): RecordSpec => ({
      kind: 'message',
      turnID: 't-1',
      requestID,
      stop: toolUses.length === 0 ? 'end' : 'tool_uses',
      toolUses: toolUses.map((name, index) => ({ id: `c-${index + 1}`, name })),
      contextTokens: 100,
      reply,
    }),
  };
}

test('it omits a turn that only woke and whose one answer is the silent end alone', () => {
  const ctx = setupTest();
  const records = ctx.build(ctx.wake(), ctx.answer('r-1', ['turn_end_silently']));

  expect(isOmittedTurn(records, 't-1')).toBeTrue();
});

test.each([
  {
    title: 'a turn that holds a message',
    specs: (ctx: ReturnType<typeof setupTest>) => [
      ctx.wake(),
      ctx.input(),
      ctx.answer('r-1', ['turn_end_silently']),
    ],
  },
  {
    title: 'a silent end beside a delivered reply',
    specs: (ctx: ReturnType<typeof setupTest>) => [
      ctx.wake(),
      ctx.answer('r-1', ['turn_end_silently'], {
        type: 'conversation.message',
        id: 'm-2',
      }),
    ],
  },
  {
    title: 'a silent end beside another call',
    specs: (ctx: ReturnType<typeof setupTest>) => [
      ctx.wake(),
      ctx.answer('r-1', ['notes_write', 'turn_end_silently']),
    ],
  },
  {
    title: 'a silent end after an earlier answer',
    specs: (ctx: ReturnType<typeof setupTest>) => [
      ctx.wake(),
      ctx.answer('r-1', ['notes_write']),
      ctx.answer('r-2', ['turn_end_silently']),
    ],
  },
  {
    title: 'a woken turn the model answered',
    specs: (ctx: ReturnType<typeof setupTest>) => [
      ctx.wake(),
      ctx.answer('r-1', [], { type: 'conversation.message', id: 'm-2' }),
    ],
  },
])('it keeps $title', (row) => {
  const ctx = setupTest();
  const records = ctx.build(...row.specs(ctx));

  expect(isOmittedTurn(records, 't-1')).toBeFalse();
});
