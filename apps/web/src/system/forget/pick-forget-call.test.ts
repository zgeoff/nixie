import { expect, test } from 'bun:test';
import { pickForgetCall } from './pick-forget-call.ts';

function setupTest() {
  return {
    subject: { type: 'garden.bed', id: 'bed-1' },
    garden: {
      name: 'garden',
      forgets: () => ({ operation: 'conversation.forget', input: { messageID: 'bed-1' } }) as const,
    },
  };
}

test.each([
  { name: 'no module owns the subject', owner: undefined },
  { name: 'its owner has none', owner: { name: 'garden' } },
])("it runs the kernel's forget when $name", (row) => {
  const ctx = setupTest();
  const picked = pickForgetCall(ctx.subject, row.owner, null);

  expect(picked).toStrictEqual({ operation: 'kernel.forget', input: { subject: ctx.subject } });
});

test("it runs the owner's own forget over the kernel's", () => {
  const ctx = setupTest();
  const picked = pickForgetCall(ctx.subject, ctx.garden, { lines: [] });

  expect(picked).toStrictEqual({
    operation: 'conversation.forget',
    input: { messageID: 'bed-1' },
  });
});

test('it runs what the owner described over its own forget', () => {
  const ctx = setupTest();
  const whole = { operation: 'code.forget', input: { run: 'run-1' } } as const;
  const picked = pickForgetCall(ctx.subject, ctx.garden, { lines: [], forget: whole });

  expect(picked).toStrictEqual(whole);
});
