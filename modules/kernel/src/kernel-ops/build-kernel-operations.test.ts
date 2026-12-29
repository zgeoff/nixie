import { expect, test } from 'bun:test';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { buildTestGarden } from './test-utils/build-test-garden.ts';

async function setupTest() {
  const host = await startTestHost({ features: [buildTestGarden({ label: 'a bed' })] });

  return { host };
}

test('it lists the kernel operations with their tool names and input schemas', async () => {
  const ctx = await setupTest();

  const offered = await ctx.host.host.readPorts((wired) =>
    ctx.host.capability().listOffered(wired),
  );

  const listed = offered
    .filter((listing) => listing.operation.startsWith('kernel.'))
    .map((listing) => [listing.operation, listing.toolName, listing.input['type']]);

  expect(listed).toStrictEqual([
    ['kernel.answer', 'kernel_answer', 'object'],
    ['kernel.withdraw', 'proposals_withdraw', 'object'],
    ['kernel.mark-seen', 'kernel_mark_seen', 'object'],
    ['kernel.questions', 'kernel_questions', 'object'],
    ['kernel.list-proposals', 'proposals_list', 'object'],
    ['kernel.activity', 'actions_list', 'object'],
    ['kernel.result', 'log_read_result', 'object'],
    ['kernel.forget', 'log_forget', 'object'],
    ['kernel.actors', 'log_list_actors', 'object'],
    ['kernel.pause', 'nixie_pause', 'object'],
    ['kernel.resume', 'nixie_resume', 'object'],
    ['kernel.status', 'nixie_status', 'object'],
  ]);
});

test('it answers unreachable to a capability that does not hold kernel.answer', async () => {
  const ctx = await setupTest();

  const answered = await ctx.host.capability(['garden.plant']).actByName('kernel.answer', {
    questionID: 'q-1',
    choice: 'approve',
    seenDescriptionVersion: null,
  });

  expect(answered).toStrictEqual({ kind: 'unreachable', operation: 'kernel.answer' });
});

test('it digests a kernel.answer input and refuses one with a key it does not name', async () => {
  const ctx = await setupTest();

  const capability = ctx.host.capability();

  const digests = [
    capability.digest('kernel.answer', {
      questionID: 'q-1',
      choice: 'approve',
      seenDescriptionVersion: null,
    }),
    capability.digest('kernel.answer', {
      questionID: 'q-1',
      choice: 'approve',
      seenDescriptionVersion: null,
      extra: true,
    }),
  ];

  expect(digests.map((digest) => digest.kind)).toStrictEqual(['parsed', 'invalid']);
});
