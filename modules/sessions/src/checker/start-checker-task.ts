import type { Clock } from '@heynixie/clock';
import type { Logger } from '@heynixie/logger';
import type { PlanLoginsHolder } from '@heynixie/models';
import type { StartLoopGuest } from '../loop/types';
import type { SystemTaskOptions } from '../task/make-system-task-runner';
import { makeSystemTaskRunner } from '../task/make-system-task-runner';
import type { RunCheck } from './checker-request';
import { startCheckerRunner } from './start-checker-runner';

export interface CheckerTaskOptions extends SystemTaskOptions {
  readonly timeoutMs: number;
  readonly clock: Clock;

  // the gateway's plan logins, which a check on a plan profile reads; set with spendStop
  readonly planLogins?: PlanLoginsHolder;

  // starts the guest of each check on a harness whose record has roles
  readonly startGuest?: StartLoopGuest;

  readonly log: Logger;
}

export interface CheckerTask {
  readonly check: RunCheck;
}

export const startCheckerTask = makeSystemTaskRunner<CheckerTaskOptions, CheckerTask>({
  role: 'checker',
  entry: 'check',
  start: async (options, session) => {
    const check = await startCheckerRunner({
      profile: session.profile,
      store: options.credentials.store,
      sandboxes: options.sandboxes,
      image: session.image,
      limits: session.limits,
      command: session.command,
      timeoutMs: options.timeoutMs,
      clock: options.clock,
      ...(options.gateway === undefined ? {} : { gateway: options.gateway }),
      ...(options.planLogins === undefined ? {} : { planLogins: options.planLogins }),
      ...(options.startGuest === undefined ? {} : { startGuest: options.startGuest }),
      log: options.log,
    });

    return { check };
  },
});
