import type { DriveContext } from '@wringer/core';
import { WringerError } from '@wringer/core';
import type { HttpClient } from '@wringer/http';
import { toSettledResult } from '@zgeoff/std';
import { monotonicClock } from '../constants.ts';
import { runHostCLI } from '../run-host-cli.ts';
import type { WaitClock } from '../types.ts';
import { previewComposeArgv } from './preview-compose-argv.ts';

interface DataResetContext extends Pick<DriveContext, 'target' | 'endpoints' | 'exec'> {
  readonly drivers: { readonly http: HttpClient };
}

// Empties the preview: nixie's next start clears its folder and installs an empty store. A restart
// keeps the container, and with it the host's proxy settings, which a new container would lose.
export async function runDataReset(
  ctx: DataResetContext,
  clock: WaitClock = monotonicClock,
): Promise<void> {
  const restarted = await toSettledResult(runEmptyingRestart(ctx));

  if (restarted.status === 'rejected') {
    await removeEmptyMark(ctx, restarted.reason);

    throw restarted.reason;
  }

  await waitForReady(ctx.drivers.http, clock);
}

async function runEmptyingRestart(ctx: DataResetContext): Promise<void> {
  await runHostCLI(ctx, ['empty-on-start']);

  const restarted = await ctx.exec([...previewComposeArgv, 'restart', 'nixie']);

  if (restarted.exitCode !== 0) {
    throw new WringerError('check-failed', {
      message: `the preview's nixie container did not restart: ${restarted.stderr.trim()}`,
    });
  }
}

// A mark left behind by a failed reset would delete whatever the user does in the preview until
// nixie next starts, with no warning.
async function removeEmptyMark(ctx: DataResetContext, failure: unknown): Promise<void> {
  const kept = await toSettledResult(runHostCLI(ctx, ['keep-on-start']));

  if (kept.status === 'rejected') {
    const reason = failure instanceof Error ? failure.message : String(failure);

    throw new WringerError('check-failed', {
      message: `${reason}. The reset still waits, so nixie's next start empties the preview`,
      hint: 'Run `bun verify action reset-data` again before you use the preview, so nothing you do in it is lost.',
    });
  }
}

const readyWaitMs = 90_000;
const readyPollMs = 500;

async function waitForReady(http: HttpClient, clock: WaitClock): Promise<void> {
  const deadlineMs = clock.nowMs() + readyWaitMs;

  for (;;) {
    // the proxy answers 502 while nixie is down
    const health = await http.request({ path: '/health/ready', evidence: false });

    if (health.status === 200) {
      return;
    }

    if (clock.nowMs() >= deadlineMs) {
      throw new WringerError('check-failed', {
        message: `the preview was not ready after its reset: /health/ready answered ${String(health.status)}`,
      });
    }

    await clock.sleep(readyPollMs);
  }
}
