import { sortCallResult } from '@heynixie/connectors/computer';
import { JSON_OBJECT_SCHEMA } from '@heynixie/log/records';
import type { DirectResult } from '@heynixie/tools/definition';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildPasswordHeldValue } from '../guard/build-password-held-value';
import { redactHeldResult } from '../guard/redact-held-result';
import type { AttemptRun } from './attempt-run';
import { buildFillScans } from './build-fill-scans';
import { createPassword } from './create-password';
import { isFillUnsent } from './is-fill-unsent';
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

// The sign-up broker. It writes the pending entry before the fill frame, in the group the call was
// approved for. The entry goes when the browser filled no field, and stays pending when the page
// may hold the password. It turns ready at signed_in or next_step.
export async function runSignUp(run: AttemptRun): Promise<DirectResult> {
  const input = signUpArguments.parse(run.attempt.arguments);
  const approvedGroup = run.expectation.group;

  invariant(approvedGroup !== null, 'a sign-up is approved for a group');

  const added = await run.options.service.addEntry({
    label: input.label,
    origins: [run.expectation.origin],
    username: input.username,
    password: createPassword(input.passwordRules),
    group: input.group,
    isAssistantOwned: true,
    state: 'pending',
    guard: run.options.service.makeSignUpGroupGuard(input.group, approvedGroup),
  });

  if (added.kind === 'refused') {
    return refuseAccount(
      'UNKNOWN_GROUP',
      'the group changed after the call was approved, so nothing was made. Ask again',
    );
  }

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
    async (secret) => ({
      secret,
      called: await run.options.computer.computer.call({
        timeoutMs: fillTimeoutMs,
        ...buildFillScans(run.scans, {
          secrets: [secret],
          origins: entry.origins,
          guard: run.options.service.guard,
        }),
        request: {
          op: 'fill',
          tab: run.guestTab,
          expectOrigin: run.expectation.origin,
          expectURL: run.expectation.url,
          fields: [
            { role: 'username' as const, value: input.username },
            { role: 'new_password' as const, value: secret },
          ],
          submit: { element: input.submit, expectTotal: null },
        },
      }),
    }),
  );

  if (filled.kind !== 'filled') {
    await run.options.service.removeUnusedEntry(account);

    return refuseAccount('ENTRY_CHANGED', `${account} changed, so nothing was filled. Ask again`);
  }

  const held = [buildPasswordHeldValue(account, filled.result.secret)];
  const sorted = sortCallResult(filled.result.called);
  const isUnsent = isFillUnsent(filled.result.called);

  if (sorted.kind === 'refused') {
    const refused = await redactHeldResult(run.options.service.guard, sorted.result, held);

    return isUnsent ? removeUnsent(run, account, refused) : keepPending(refused, account);
  }

  if (sorted.reply.kind !== 'filled' && sorted.reply.kind !== 'fill-refused') {
    return keepPending(
      refuseAccount('COMPUTER_FAILED', 'the browser did not answer the fill with a fill reply'),
      account,
    );
  }

  await writeFillFailureRecord(run, {
    tool: 'account.sign_up',
    account,
    reply: sorted.reply,
    heldSecrets: held,
  });

  const picked = pickFillResult(sorted.reply, {
    tool: 'account.sign_up',
    tab: input.tab,
    account,
    isAssistantOwned: true,
    isMailOn: run.options.isMailOn,
    ownerName: run.options.ownerName,
  });

  // read from the result as the fill made it, because a scrub could cut a status word that another
  // entry's password happens to equal
  const isReady =
    picked.result['status'] === 'signed_in' || picked.result['status'] === 'next_step';

  const result = await redactHeldResult(run.options.service.guard, picked, held);

  if (!sorted.reply.ok) {
    return isUnsent ? removeUnsent(run, account, result) : keepPending(result, account);
  }

  if (isReady) {
    await run.options.service.readyEntry(account);
  }

  return { result: { ...result.result, account, state: isReady ? 'ready' : 'pending' } };
}

async function removeUnsent(
  run: AttemptRun,
  account: string,
  result: DirectResult,
): Promise<DirectResult> {
  await run.options.service.removeUnusedEntry(account);

  return result;
}

// The result of a call whose outcome the site alone knows. A refusal names the entry that may hold
// the password the site took, and any other result carries it.
function keepPending(result: DirectResult, account: string): DirectResult {
  const refused = JSON_OBJECT_SCHEMA.safeParse(result.result['refused']);

  if (!refused.success) {
    return { ...result, result: { ...result.result, account, state: 'pending' } };
  }

  const message = typeof refused.data['message'] === 'string' ? refused.data['message'] : '';

  return {
    ...result,
    result: {
      refused: {
        ...refused.data,
        message: `${message}. The site may have taken the password, so ${account} stays pending in the vault until its first sign-in`,
      },
    },
  };
}
