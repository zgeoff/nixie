import { sortCallResult } from '@heynixie/connectors/computer';
import type { DirectResult } from '@heynixie/tools/definition';
import { z } from 'zod';
import type { AttemptRun } from './attempt-run';
import { buildFillScans } from './build-fill-scans';
import { createPassword } from './create-password';
import { passwordRulesSchema } from './password-rules';
import { pickFillResult } from './pick-fill-result';
import { refuseAccount } from './refuse-account';
import { writeFillFailureRecord } from './write-fill-failure-record';

const signUpArguments = z.object({
  tab: z.string().min(1),
  label: z.string().min(1),
  username: z.string().min(1),
  submit: z.string().min(1),
  passwordRules: passwordRulesSchema.optional(),
  group: z.string().min(1).optional(),
});

const fillTimeoutMs = 60_000;

// The sign-up broker. It writes the pending entry before the guest gets the fill frame. A guest
// that refuses has filled nothing, so the entry goes. Otherwise it stays, and turns ready when the
// sign-up reaches signed_in or next_step.
export async function runSignUp(run: AttemptRun): Promise<DirectResult> {
  const input = signUpArguments.parse(run.attempt.arguments);

  const group = await run.options.service.readSignUpGroup(input.group);

  if (group === null || group.shortID !== run.expectation.group) {
    return refuseAccount(
      'UNKNOWN_GROUP',
      'the group changed after the call was approved, so nothing was made. Ask again',
    );
  }

  const added = await run.options.service.addEntry({
    label: input.label,
    origins: [run.expectation.origin],
    username: input.username,
    password: createPassword(input.passwordRules),
    group: input.group,
    isAssistantOwned: true,
    state: 'pending',
    guard: () => Promise.resolve(true),
  });

  if (added.kind !== 'added') {
    return refuseAccount('UNKNOWN_GROUP', 'the group is gone, so nothing was made. Ask again');
  }

  const account = added.account;

  const entry = await run.options.service.readEntryFacts(account);

  if (entry === null) {
    return refuseAccount('ENTRY_CHANGED', `${account} is gone, so nothing was filled. Ask again`);
  }

  const filled = await run.options.service.fillEntry(
    { account, expectedVersion: entry.version },
    (secret) =>
      run.options.computer.computer.call({
        timeoutMs: fillTimeoutMs,
        ...buildFillScans(run.scans, [secret], entry.origins),
        request: {
          op: 'fill',
          tab: run.guestTab,
          expectOrigin: run.expectation.origin,
          expectURL: run.expectation.url,
          fields: [
            { role: 'username' as const, value: input.username },
            { role: 'new_password' as const, value: secret },
          ],
          submit: { element: input.submit },
        },
      }),
  );

  if (filled.kind !== 'filled') {
    await run.options.service.removeUnusedEntry(account);

    return refuseAccount('ENTRY_CHANGED', `${account} changed, so nothing was filled. Ask again`);
  }

  const sorted = sortCallResult(filled.result);

  if (
    sorted.kind === 'refused' ||
    (sorted.reply.kind !== 'filled' && sorted.reply.kind !== 'fill-refused')
  ) {
    await run.options.service.removeUnusedEntry(account);

    return sorted.kind === 'refused'
      ? sorted.result
      : refuseAccount('COMPUTER_FAILED', 'the browser did not answer the fill with a fill reply');
  }

  // the dump of a refusal is taken while the entry still holds its password, which the redaction
  // pass then dots out
  await writeFillFailureRecord(run, {
    tool: 'account.sign_up',
    account,
    reply: sorted.reply,
    extraSecrets: [],
  });

  const result = pickFillResult(sorted.reply, {
    tool: 'account.sign_up',
    tab: input.tab,
    account,
    isAssistantOwned: true,
    isMailOn: run.options.isMailOn,
    ownerName: run.options.ownerName,
  });

  if (!sorted.reply.ok) {
    await run.options.service.removeUnusedEntry(account);

    return result;
  }

  const isReady =
    result.result['status'] === 'signed_in' || result.result['status'] === 'next_step';

  if (isReady) {
    await run.options.service.readyEntry(account);
  }

  return { result: { ...result.result, account, state: isReady ? 'ready' : 'pending' } };
}
