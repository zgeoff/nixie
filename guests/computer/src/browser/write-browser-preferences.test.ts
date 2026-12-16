import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeBrowserPreferences } from './write-browser-preferences';

async function setupTest() {
  const profile = await mkdtemp(join(tmpdir(), 'prefs-'));

  onTestFinished(() => rm(profile, { recursive: true, force: true }));

  const path = join(profile, 'Default', 'Preferences');

  return {
    profile,
    writePreferences: async (text: string) => {
      await mkdir(join(profile, 'Default'), { recursive: true });
      await writeFile(path, text);
    },
    readPreferences: async (): Promise<unknown> => {
      const text = await readFile(path, 'utf8');

      return JSON.parse(text);
    },
  };
}

test('it turns the password manager and autofill off in a new profile', async () => {
  const ctx = await setupTest();

  await writeBrowserPreferences(ctx.profile);

  const written = await ctx.readPreferences();

  expect(written).toMatchObject({
    credentials_enable_service: false,
    profile: { password_manager_enabled: false },
    autofill: { profile_enabled: false, credit_card_enabled: false },
  });
});

test('it keeps the other preferences of a profile and overrides the ones it turns on', async () => {
  const ctx = await setupTest();

  await ctx.writePreferences(
    JSON.stringify({
      credentials_enable_service: true,
      profile: { name: 'Person 1', password_manager_enabled: true },
      browser: { theme: 'dark' },
    }),
  );

  await writeBrowserPreferences(ctx.profile);

  const written = await ctx.readPreferences();

  expect(written).toMatchObject({
    credentials_enable_service: false,
    profile: { name: 'Person 1', password_manager_enabled: false },
    browser: { theme: 'dark' },
  });
});

test('it starts over from a preferences file it cannot read', async () => {
  const ctx = await setupTest();

  await ctx.writePreferences('not json');

  await writeBrowserPreferences(ctx.profile);

  const written = await ctx.readPreferences();

  expect(written).toMatchObject({ autofill: { profile_enabled: false } });
});

test('it marks a crashed exit as clean, so Chromium offers no restore', async () => {
  const ctx = await setupTest();

  await ctx.writePreferences(
    JSON.stringify({ profile: { name: 'Person 1', exit_type: 'Crashed', exited_cleanly: false } }),
  );

  await writeBrowserPreferences(ctx.profile);

  const written = await ctx.readPreferences();

  expect(written).toMatchObject({
    profile: { name: 'Person 1', exit_type: 'Normal', exited_cleanly: true },
  });
});
