import { expect, test } from 'bun:test';
import { startScreensHost } from '../test-utils/start-screens-host.ts';
import { readMatchWords } from './read-match-words.ts';
import { SCREENS_OFFERS } from './screens-offers.ts';

async function setupTest() {
  const host = await startScreensHost();
  const tab = await host.openTab('ses-hall');

  const readWords = (asked: unknown) =>
    host.read((tx) =>
      readMatchWords(
        tx,
        { readDeviceName: () => Promise.resolve('Hallway tablet') },
        { name: 'changed', match: SCREENS_OFFERS.changed.match.parse(asked) },
      ),
    );

  return { ...host, screenID: tab.screenID, readWords };
}

test('it names the screen and the way it changes', async () => {
  const ctx = await setupTest();
  const words = await ctx.readWords({ screenID: ctx.screenID, to: 'offline' });

  expect(words).toBe('the Hallway tablet goes offline');
});

test('it reads as any screen, either way, when the wait names neither', async () => {
  const ctx = await setupTest();
  const words = await ctx.readWords({});

  expect(words).toBe('any screen comes online or goes offline');
});

test('it has no words once the screen is removed', async () => {
  const ctx = await setupTest();

  await ctx.endSession('ses-hall', 'signed-out');

  const words = await ctx.readWords({ screenID: ctx.screenID });

  expect(words).toBeNull();
});
