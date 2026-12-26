import { expect, test } from 'bun:test';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';

async function setupTest() {
  const kit = defineFeature<object>()({ name: 'chat', subjects: {}, migrations: [] });

  const shout = kit.operation({
    description: 'Says a line to an address.',
    input: z.object({ to: z.string() }),
    output: z.null(),
    impact: (input) => ({
      changesData: false,
      undoable: false,
      destinations: [{ kind: 'email', id: input.to }],
      widensAccess: false,
    }),
    describe: (input) => ({ sentence: `Say a line to ${input.to}.`, fields: [] }),
    apply: () => Promise.resolve(done(null)),
  });

  const chat = kit.feature({ operations: { 'chat.shout': shout } });

  const host = await startTestHost({ features: [chat] });

  return { capability: host.capability(['chat.shout']) };
}

test('it fails an ordinary operation that reaches a destination but declares no send', async () => {
  const ctx = await setupTest();
  const shouted = await ctx.capability.act('chat.shout', { to: 'ana@example.test' });

  expect(shouted).toStrictEqual({
    kind: 'failed',
    actionID: expect.any(String),
    reason: 'chat.shout reaches a destination but declares no send',
  });
});
