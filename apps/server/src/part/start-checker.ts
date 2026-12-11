import type { CheckerTask } from '@heynixie/sessions/checker';
import { startCheckerTask } from '@heynixie/sessions/checker';
import { buildLoopSettings } from '../sandbox/build-loop-settings';
import { toImageNames } from '../sandbox/to-image-names';
import type { CrashHarness } from '../server/join-crash-harness';
import type { ServerParts } from '../types';

export async function startChecker(
  parts: ServerParts,
  harness: CrashHarness | undefined,
): Promise<CheckerTask> {
  const checker = await startCheckerTask({
    models: parts.config.models,
    credentials: parts.credentials,
    sandboxes: parts.tools.adapter,
    images: toImageNames(parts.images),
    timeoutMs: parts.config.skills.checkerTimeoutMs,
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
