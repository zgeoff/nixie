import { expect, onTestFinished, test } from 'bun:test';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { toSettledResult } from '@zgeoff/std';
import { makeLeavingScan } from '../gate/make-leaving-scan.ts';
import { OWN_ACCOUNT } from '../shell/terminal-account.ts';
import { launchBrowser } from './launch-browser.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'launch-browser-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const executablePath = join(folder, 'chromium');

  await writeFile(executablePath, `#!/bin/sh\nprintf '%s\\n' "$@" > "$0.args"\n`);
  await chmod(executablePath, 0o755);

  return {
    readLaunchArgs: async () => {
      // the stand-in exits at once, so the launch always fails, after the switches are written
      await toSettledResult(
        launchBrowser({
          profile: join(folder, 'profile'),
          proxyPort: 1,
          account: OWN_ACCOUNT,
          timeZone: 'UTC',
          locale: null,
          display: null,
          executablePath,
          scan: makeLeavingScan(1),
          hasTypedValue: () => false,
          checkRequest: () => Promise.resolve(null),
          log: () => {},
        }),
      );

      const text = await readFile(`${executablePath}.args`, 'utf8');

      return text.split('\n');
    },
  };
}

test.each([
  [
    '--disable-features=',
    ['WebRtcHideLocalIpsWithMdns', 'PasswordManagerOnboarding', 'AutofillServerCommunication'],
  ],
  ['--enable-features=', ['ConnectionAllowlists']],
])(
  "it passes one last %s switch that holds Playwright's own list and nixie's",
  async (prefix, own) => {
    const ctx = await setupTest();
    const args = await ctx.readLaunchArgs();

    const lists = args
      .filter((arg) => arg.startsWith(prefix))
      .map((arg) => arg.slice(prefix.length).split(','));

    const [playwrightList = [], lastList = []] = lists;

    expect({ switchCount: lists.length, last: lastList.toSorted() }).toStrictEqual({
      switchCount: 2,
      last: [...playwrightList, ...own].toSorted(),
    });
  },
);
