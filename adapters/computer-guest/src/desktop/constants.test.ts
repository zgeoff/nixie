import { expect, test } from 'bun:test';
import { dirname, join } from 'node:path';
import {
  CHROME_ACCOUNT,
  CHROMIUM_LAUNCHER_PATH,
  DISK_FOLDERS,
  SCREEN_ACCOUNT,
  TERMINAL_ACCOUNT,
} from './constants.ts';

async function setupTest() {
  return {
    dockerfile: await Bun.file(
      join(import.meta.dir, '../../../../guests/computer/Dockerfile'),
    ).text(),
  };
}

test.each([CHROME_ACCOUNT, TERMINAL_ACCOUNT, SCREEN_ACCOUNT])(
  'it creates the $name account in the image with the ids the guest uses',
  async (account) => {
    const ctx = await setupTest();

    expect(ctx.dockerfile).toInclude(`groupadd -g ${String(account.gid)} ${account.name}`);
    expect(ctx.dockerfile).toInclude(`useradd -u ${String(account.uid)} -g ${String(account.gid)}`);
    expect(ctx.dockerfile).toInclude(`-d ${account.home} -s`);
  },
);

test('it makes the folders that nixie copies in the image, each for its own account', async () => {
  const ctx = await setupTest();

  expect(ctx.dockerfile).toInclude(`-m 0700 -o chrome -g chrome ${DISK_FOLDERS.profile}`);
  expect(ctx.dockerfile).toInclude(`-m 0700 -o terminal -g terminal ${DISK_FOLDERS.files}`);
});

test('it keeps both folders right under the home that root holds', () => {
  expect([dirname(DISK_FOLDERS.profile), dirname(DISK_FOLDERS.files)]).toStrictEqual([
    DISK_FOLDERS.home,
    DISK_FOLDERS.home,
  ]);
});

test('it installs the launcher that drops Chromium to its own account', async () => {
  const ctx = await setupTest();

  expect(ctx.dockerfile).toInclude(
    `setpriv --reuid=${String(CHROME_ACCOUNT.uid)} --regid=${String(CHROME_ACCOUNT.gid)} --clear-groups`,
  );

  expect(ctx.dockerfile).toInclude(CHROMIUM_LAUNCHER_PATH);
});

test('it keeps the three accounts apart, so none can signal or trace another', () => {
  const ids = [CHROME_ACCOUNT, TERMINAL_ACCOUNT, SCREEN_ACCOUNT].map((account) => account.uid);

  expect(new Set(ids).size).toBe(3);
});

test.each(['xdotool', 'x11-utils', 'scrot'])(
  'it installs %s, which the screen tools run as the display account',
  async (name) => {
    const ctx = await setupTest();

    expect(ctx.dockerfile).toMatch(
      new RegExp(`apt-get install[^\\n]*\\s${name}(?:\\s|\\\\|$)`, 'u'),
    );
  },
);
