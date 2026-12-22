import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { testKernelContexts } from '../../test-utils/test-kernel-contexts.ts';
import { seedUnmarkedAbandonedSend } from './seed-unmarked-abandoned-send.ts';

test('it ends the send with an outcome that says nothing of a lost attempt', async () => {
  const host = await startTestHost({ features: [] });

  const context = testKernelContexts.get(host);

  invariant(context !== undefined, 'a test host holds its kernel context');

  await seedUnmarkedAbandonedSend(context, 'send-1');

  const envelopes = await context.read((ktx) =>
    context.log.read(ktx.tx, { subject: { type: 'kernel.send', id: 'send-1' }, limit: 10 }),
  );

  expect(envelopes.map((envelope) => [envelope.kind, envelope.clear])).toStrictEqual([
    ['kernel.send-outcome', { kind: 'abandoned', by: 'owner', confirmedBy: null }],
  ]);
});
