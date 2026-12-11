import type { CheckerTask } from '@heynixie/sessions/checker';
import { startCheckerTask } from '@heynixie/sessions/checker';
import { buildLoopSettings } from '../sandbox/build-loop-settings';
import { toImageNames } from '../sandbox/to-image-names';
import type { CrashHarness } from '../server/join-crash-harness';
import type { ServerParts } from '../types';

// A live check took about 9 s, so 20 s keeps a slow check inside the timeout.
const checkerTimeoutMs = 20_000;

export async function startChecker(
  parts: ServerParts,
  harness: CrashHarness | undefined,
): Promise<CheckerTask> {
  const checker = await startCheckerTask({
    models: parts.config.models,
    credentials: parts.credentials,
    sandboxes: parts.tools.adapter,
    images: toImageNames(parts.images),
    timeoutMs: checkerTimeoutMs,
    ...(parts.spend === null
      ? {}
      : { gateway: parts.spend.gateway, planLogins: parts.spend.planLogins }),
    startGuest: buildLoopSettings(parts.config, harness).startGuest,
    clock: parts.context.clock,
    log: parts.log,
  });

  await parts.cleanup.defer(() => checker.stop());

  return { check: checker.check };
}
