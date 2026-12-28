import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestStack } from '../apps/nixie/src/test-utils/create-test-stack.ts';
import { startServedJourney } from '../apps/nixie/src/test-utils/start-served-journey.ts';
import { writeInstalledStore } from '../apps/nixie/src/test-utils/write-installed-store.ts';
import { createAppClient } from '../verify/src/verify/harness/app-client.ts';

async function setupTest() {
  const stack = createTestStack();
  const folder = mkdtempSync(join(tmpdir(), 'preview-persona-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const store = await writeInstalledStore(folder);
  const journey = await startServedJourney(store, 0);

  stack.defer(async () => {
    await journey.stop();
  });

  const device = await journey.enrol('Shed tablet');

  return {
    user: journey.client(device.token),

    // signs in as the preview's program does at each of its starts
    openApp: () => createAppClient(journey.url, journey.issueCode, (url, init) => fetch(url, init)),
  };
}

test('it writes the persona of a new store', async () => {
  const ctx = await setupTest();
  const app = await ctx.openApp();

  await app.writeFirstPersona('You are Wren.');

  const read = await ctx.user.act('instructions.read', { prompt: 'persona' });

  expect(read).toMatchObject({ kind: 'done', value: { version: 1, text: 'You are Wren.' } });
});

test.each([
  { name: 'rewrote', body: 'You are Pip.' },
  { name: 'cleared', body: '' },
])('it keeps the persona that the user $name when the program starts again', async (row) => {
  const ctx = await setupTest();
  const first = await ctx.openApp();

  await first.writeFirstPersona('You are Wren.');
  await ctx.user.act('instructions.edit', { prompt: 'persona', version: 1, body: row.body });

  const next = await ctx.openApp();

  await next.writeFirstPersona('You are Wren.');

  const read = await ctx.user.act('instructions.read', { prompt: 'persona' });

  expect(read).toMatchObject({ kind: 'done', value: { version: 2, text: row.body } });
});
