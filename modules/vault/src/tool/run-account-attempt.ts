import { makeActionScans, refuseTabGone } from '@heynixie/connectors/computer';
import type { ActionAttempt, ProviderResponse } from '@heynixie/connectors/connector';
import { CredentialRemovedError } from '@heynixie/credentials';
import type { DirectResult } from '@heynixie/tools/definition';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { AccountToolOptions } from './account-tool-options';
import type { AttemptRun } from './attempt-run';
import { formatRefusalReason } from './format-refusal-reason';
import { refuseAccount } from './refuse-account';
import { runAddOrigin } from './run-add-origin';
import { runRotate } from './run-rotate';
import { runSignIn } from './run-sign-in';
import { runSignUp } from './run-sign-up';

const refusalSchema = z.object({
  code: z.string(),
  message: z.string(),
  report: z.unknown().optional(),
});

// Runs one attempt of an approved account call and sorts its outcome for the action queue. A
// refusal ends the action with its code, its sentence and the fill report, and a busy computer asks
// the queue to retry, so it keeps what the attempt expects of the page for the next one.
export async function runAccountAttempt(
  options: AccountToolOptions,
  attempt: ActionAttempt,
): Promise<ProviderResponse> {
  const result = await runAttempt(options, attempt);

  const refused = refusalSchema.safeParse(result.result['refused']);

  if (!refused.success) {
    options.expectations.delete(attempt.actionHash);

    return { kind: 'success', result: result.result };
  }

  const reason = formatRefusalReason(refused.data);

  if (refused.data.code === 'BUSY' || refused.data.code === 'COMPUTER_MOVING') {
    return { kind: 'refused_retryable', reason };
  }

  options.expectations.delete(attempt.actionHash);

  return { kind: 'refused', reason };
}

const accountArguments = z.object({
  tab: z.string().min(1),
  account: z.string().min(1).optional(),
});

async function runAttempt(
  options: AccountToolOptions,
  attempt: ActionAttempt,
): Promise<DirectResult> {
  const expectation = options.expectations.get(attempt.actionHash);
  const parsed = accountArguments.parse(attempt.arguments);
  const guestTab = options.computer.computer.tabs.find(parsed.tab);

  if (guestTab === null) {
    return refuseTabGone(options.computer, parsed.tab);
  }

  if (expectation === undefined) {
    return refuseAccount(
      'PAGE_CHANGED',
      'nixie restarted since the call was prepared, so it cannot tell the page is the same',
    );
  }

  const run: AttemptRun = {
    options,
    attempt,
    guestTab,
    expectation,
    scans: makeActionScans(options.computer),
  };

  try {
    // a locked entry's secret reads only inside the key that the action's tap holds open
    return await options.service.holdTap(attempt.actionID, () =>
      match(attempt.tool)
        .with('account.sign_in', () => runSignIn(run))
        .with('account.sign_up', () => runSignUp(run))
        .with('account.rotate', () => runRotate(run))
        .otherwise(() => runAddOrigin(run)),
    );
  } catch (error) {
    if (error instanceof CredentialRemovedError) {
      return refuseAccount(
        'ENTRY_CHANGED',
        `${parsed.account ?? 'the account'} was forgotten after it was approved, so nothing was filled. Ask again`,
      );
    }

    throw error;
  }
}
