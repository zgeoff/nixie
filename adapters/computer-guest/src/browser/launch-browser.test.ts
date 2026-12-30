import { expect, test } from 'bun:test';
import { chmod, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readOptionalText, toSettledResult } from '@zgeoff/std';
import { createTempDir } from '@zgeoff/testing/fs';
import { match } from 'ts-pattern';
import { makeLeavingScan } from '../gate/make-leaving-scan.ts';
import { OWN_ACCOUNT } from '../test-utils/own-account.ts';
import { launchBrowser } from './launch-browser.ts';
import type { BrowserLaunch } from './launch-browser.ts';

type LaunchOutcome = Awaited<ReturnType<typeof toSettledResult<unknown>>>;

async function setupTest() {
  const folder = createTempDir('launch-browser-').path;
  const executablePath = join(folder, 'chromium');

  // a stand-in for Chromium, so the unit lane can read the switches with no browser installed
  await writeFile(executablePath, `#!/bin/sh\nprintf '%s\\n' "$@" > "$0.args"\n`);
  await chmod(executablePath, 0o755);

  const launch: BrowserLaunch = {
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
  };

  return {
    launch,

    // the stand-in exits at once, so the launch fails after it writes its switches; when it wrote
    // none, the launch's own error says why
    readStandInArgs: async (outcome: LaunchOutcome) => {
      const text = await readOptionalText(`${executablePath}.args`);

      if (text !== undefined) {
        return text.split('\n');
      }

      throw match(outcome)
        .with({ status: 'rejected' }, (rejected) => rejected.reason)
        .with({ status: 'fulfilled' }, () => new Error('the launch never started the stand-in'))
        .exhaustive();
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
    const outcome = await toSettledResult(launchBrowser(ctx.launch));
    const args = await ctx.readStandInArgs(outcome);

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
