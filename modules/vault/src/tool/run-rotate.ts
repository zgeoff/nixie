import { sortCallResult } from '@heynixie/connectors/computer';
import type { DirectResult } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildPasswordHeldValue } from '../guard/build-password-held-value';
import { redactHeldResult } from '../guard/redact-held-result';
import type { AttemptRun } from './attempt-run';
import { buildFillScans } from './build-fill-scans';
import { buildLockedMessage } from './build-locked-message';
import { createPassword } from './create-password';
import { passwordRulesSchema } from './password-rules';
import { pickFillResult } from './pick-fill-result';
import { refuseAccount } from './refuse-account';
import { writeFillFailureRecord } from './write-fill-failure-record';

const rotateArguments = z.object({
  tab: z.string().min(1),
  account: z.string().min(1),
  submit: z.string().min(1),
  passwordRules: passwordRulesSchema.optional(),
});

const fillTimeoutMs = 60_000;

// The rotate broker. A page that navigated took the new password, so it becomes the entry's secret.
// A page that stayed did not, and the new password is in no entry, so this call dots it out of its
// own result and of the dump.
export async function runRotate(run: AttemptRun): Promise<DirectResult> {
  const input = rotateArguments.parse(run.attempt.arguments);

  const entry = await run.options.service.readEntryFacts(input.account);

  if (entry === null) {
    return refuseAccount('UNKNOWN_ACCOUNT', `no account has the ID ${input.account}`);
  }

  if (entry.state === 'forgotten' || entry.version !== run.expectation.version) {
    return refuseAccount(
      'ENTRY_CHANGED',
      `${input.account} changed after it was approved, so nothing was filled. Ask again`,
    );
  }

  if (!entry.isAssistantOwned) {
    return refuseAccount('NOT_OWN_ACCOUNT', `${input.account} is not an account you made`);
  }

  const next = createPassword(input.passwordRules);

  const filled = await run.options.service.fillEntry(
    { account: input.account, expectedVersion: run.expectation.version },
    async (secret) => ({
      secret,
      called: await run.options.computer.computer.call({
        timeoutMs: fillTimeoutMs,
        ...buildFillScans(run.scans, {
          secrets: [secret, next],
          origins: entry.origins,
          guard: run.options.service.guard,
        }),
        request: {
          op: 'fill',
          tab: run.guestTab,
          expectOrigin: run.expectation.origin,
          expectURL: run.expectation.url,
          fields: [
            { role: 'current_password' as const, value: secret },
            { role: 'new_password' as const, value: next },
          ],
          submit: { element: input.submit, expectTotal: null },
        },
      }),
    }),
  );

  if (filled.kind === 'not_found') {
    return refuseAccount('UNKNOWN_ACCOUNT', `no account has the ID ${input.account}`);
  }

  if (filled.kind === 'locked') {
    return refuseAccount('TAP_REQUIRED', buildLockedMessage(input.account));
  }

  if (filled.kind === 'changed') {
    return refuseAccount(
      'ENTRY_CHANGED',
      `${input.account} changed after it was approved, so nothing was filled. Ask again`,
    );
  }

  const held = [
    buildPasswordHeldValue(input.account, filled.result.secret),
    buildPasswordHeldValue(input.account, next),
  ];

  const sorted = sortCallResult(filled.result.called);

  if (sorted.kind === 'refused') {
    return redactHeldResult(run.options.service.guard, sorted.result, held);
  }

  if (sorted.reply.kind !== 'filled' && sorted.reply.kind !== 'fill-refused') {
    return refuseAccount(
      'COMPUTER_FAILED',
      'the browser did not answer the fill with a fill reply',
    );
  }

  await writeFillFailureRecord(run, {
    tool: 'account.rotate',
    account: input.account,
    reply: sorted.reply,
    heldSecrets: held,
  });

  const picked = pickFillResult(sorted.reply, {
    tool: 'account.rotate',
    tab: input.tab,
    account: input.account,
    isAssistantOwned: true,
    isMailOn: run.options.isMailOn,
    ownerName: run.options.ownerName,
  });

  // read from the result as the fill made it, because a scrub could cut a status word that another
  // entry's password happens to equal
  const isChanged = picked.result['status'] === 'changed';

  const result = await redactHeldResult(run.options.service.guard, picked, held);

  if (!isChanged) {
    return { ...result, result: { ...result.result, account: input.account } };
  }

  // a locked entry takes its new password under the key that this attempt holds, so the copies of the
  // key that the passkeys hold stay as they are
  const heldKey = run.options.service.readHeldKey(entry.entryID);

  const updated = await run.options.service.updateEntry({
    account: input.account,
    group: undefined,
    password: next,
    ...(heldKey === null ? {} : { key: heldKey }),
    guard: run.options.service.makeVersionGuard(input.account, run.expectation.version),
  });

  if (updated.kind !== 'updated') {
    return refuseAccount(
      'ENTRY_CHANGED',
      `${input.account} changed while the site took a new password, so the entry no longer holds the password that works. Reset the password through the site, then ask the user to put it in the vault`,
    );
  }

  return { ...result, result: { ...result.result, account: input.account } };
}
