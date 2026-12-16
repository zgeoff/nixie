import { expect, onTestFinished, test } from 'bun:test';
import { manualClock } from '@heynixie/core/test-utils';
import { buildScriptedProvider } from '@heynixie/model-loop/test-utils';
import { startAPIHost } from '../start-api-host.ts';
import { openAPIHostPage } from './open-api-host-page.ts';

test('it signs a browser in to the host and shows the conversation', async () => {
  const host = await startAPIHost({
    clock: manualClock(1_800_000_000_000),
    provider: buildScriptedProvider([]).provider,
    holdWord: 'passport',
  });

  onTestFinished(async () => {
    await host.stop();
  });

  const page = await openAPIHostPage(host);

  await page.signIn();

  const shown = await page.waitForText('No messages yet.');

  expect(shown).toInclude('Sign out');
});
