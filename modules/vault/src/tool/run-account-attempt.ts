import { makeActionScans, refuseTabGone } from '@heynixie/connectors/computer';
import type { ActionAttempt, ProviderResponse } from '@heynixie/connectors/connector';
import { CredentialRemovedError } from '@heynixie/credentials';
import type { DirectResult } from '@heynixie/tools/definition';
import { z } from 'zod';
import type { AccountToolOptions } from './account-tool-options';
import type { AttemptRun } from './attempt-run';
import { refuseAccount } from './refuse-account';
import { runAddOrigin } from './run-add-origin';
import { runSignIn } from './run-sign-in';

// Runs one attempt of an approved account call and sorts its outcome for the action queue. A
// refusal ends the action with its sentence, and a busy computer asks the queue to retry.
export async function runAccountAttempt(
  options: AccountToolOptions,
  attempt: ActionAttempt,
): Promise<ProviderResponse> {
  const result = await runAttempt(options, attempt);

  const refused = z
    .object({ code: z.string(), message: z.string() })
    .safeParse(result.result['refused']);

  if (!refused.success) {
    return { kind: 'success', result: result.result };
  }

  return refused.data.code === 'BUSY' || refused.data.code === 'COMPUTER_MOVING'
    ? { kind: 'refused_retryable', reason: refused.data.message }
    : { kind: 'refused', reason: refused.data.message };
}

const accountArguments = z.object({ tab: z.string().min(1), account: z.string().min(1) });

async function runAttempt(
  options: AccountToolOptions,
  attempt: ActionAttempt,
): Promise<DirectResult> {
  const expectation = options.expectations.get(attempt.actionHash);

  options.expectations.delete(attempt.actionHash);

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
    return attempt.tool === 'account.sign_in' ? await runSignIn(run) : await runAddOrigin(run);
  } catch (error) {
    if (error instanceof CredentialRemovedError) {
      return refuseAccount(
        'ENTRY_CHANGED',
        `${parsed.account} was forgotten after it was approved, so nothing was filled. Ask again`,
      );
    }

    throw error;
  }
}
