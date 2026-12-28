import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readErrorStatus } from '@heynixie/contract';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { toSettledResult } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { signInDevice } from '../../start/test-utils/sign-in-device.ts';
import { createTestStack } from '../create-test-stack.ts';
import { readOldInstall } from './read-old-install.ts';
import { startOldInstall } from './start-old-install.ts';
import { writeOldInstall } from './write-old-install.ts';
import { writeRestoredOldInstall } from './write-restored-old-install.ts';

// An old installation restored from its own backup, started again.
async function setupTest() {
  const stack = createTestStack();

  const folder = await mkdtemp(join(tmpdir(), 'nixie-old-restore-'));

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  const old = await writeOldInstall(folder);

  await writeRestoredOldInstall(old, join(folder, 'backup'));

  const started = await startOldInstall(old);

  stack.defer(started.stop);

  // The restore ends every session, so you sign a device in again.
  const session = await signInDevice(started.nixie, 'New phone');

  return { old, started, client: started.connect(session.token) };
}

test("it holds a restored old installation, and ends the old device's session", async () => {
  const ctx = await setupTest();

  const oldDevice = ctx.started.connect(ctx.old.token);

  const refused = await toSettledResult(oldDevice.act('kernel.status', {}));
  const status = await ctx.client.act('kernel.status', {});

  invariant(refused.status === 'rejected', 'the old session ended');
  invariant(status.kind === 'done', `the status read ended ${status.kind}`);

  expect({
    oldDevice: readErrorStatus(refused.reason),
    holds: status.value.holds.map((hold) => hold.reason),
  }).toStrictEqual({ oldDevice: 401, holds: ['kernel.restored'] });
});

test('it runs nothing you approve on a restored old installation until you resume, then runs it once', async () => {
  const ctx = await setupTest();

  const card = ctx.old.seen.questions.find((question) => question.operation === 'notebook.write');

  invariant(card?.description.kind === 'drawn', 'the old installation left the card of the note');

  ctx.started.scripted.push({ text: 'The note is written.' });

  await ctx.client.act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
  });

  await waitForQuiet();

  const held = await readOldInstall(ctx.client);

  const heldRequests = ctx.started.scripted.requests.length;

  await ctx.client.act('kernel.resume', {});

  await waitFor(() => {
    expect(ctx.started.scripted.countLeft()).toBe(0);
  });

  const resumed = await readOldInstall(ctx.client);

  expect({
    held: [heldRequests, held.notes.length],
    resumed: [ctx.started.scripted.requests.length, resumed.notes.length],
  }).toStrictEqual({ held: [0, 0], resumed: [1, 1] });
});

test('it repeats no report and opens no second run when you resume a restored old installation', async () => {
  const ctx = await setupTest();

  await ctx.client.act('kernel.resume', {});

  // A new message's answer comes after any work that the resume would have started.
  ctx.started.scripted.push({ text: 'All is as you left it.' });

  await ctx.client.act('conversation.post', { text: 'Where were we?' });

  await waitFor(() => {
    expect(ctx.started.scripted.countLeft()).toBe(0);
  });

  const after = await readOldInstall(ctx.client);

  expect({
    requests: ctx.started.scripted.requests.length,
    reports: after.conversation.filter(
      (message) => message.state === 'present' && message.text?.startsWith('Report from') === true,
    ).length,
    runs: after.tasks.map((task) => task.run?.runID ?? null),
    cards: after.questions.map((question) => [question.id, question.actionID]),
  }).toStrictEqual({
    requests: 1,
    reports: 1,
    runs: ctx.old.seen.tasks.map((task) => task.run?.runID ?? null),
    cards: ctx.old.seen.questions.map((question) => [question.id, question.actionID]),
  });
});
