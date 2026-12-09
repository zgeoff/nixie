import { sortCallResult } from '@heynixie/connectors/computer';
import type { DirectResult } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildPasswordHeldValue } from '../guard/build-password-held-value';
import { redactHeldResult } from '../guard/redact-held-result';
import type { AttemptRun } from './attempt-run';
import { buildFillScans } from './build-fill-scans';
import { buildLockedMessage } from './build-locked-message';
import { pickFillResult } from './pick-fill-result';
import { refuseAccount } from './refuse-account';
import { writeFillFailureRecord } from './write-fill-failure-record';

const signInArguments = z.object({
  tab: z.string().min(1),
  account: z.string().min(1),
  submit: z.string().min(1),
});

const fillTimeoutMs = 60_000;

// The sign-in broker: checks that the entry is live and is the version the owner approved, reads
// its secret through the credential store, and sends the fill frame to the guest over its private
// channel. The secret lives inside this one call, and nothing logs the frame's body.
export async function runSignIn(run: AttemptRun): Promise<DirectResult> {
  const input = signInArguments.parse(run.attempt.arguments);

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

  const filled = await run.options.service.fillEntry(
    { account: input.account, expectedVersion: run.expectation.version },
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
            ...(entry.username === null
              ? []
              : [{ role: 'username' as const, value: entry.username }]),
            { role: 'password' as const, value: secret },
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

  const held = [buildPasswordHeldValue(input.account, filled.result.secret)];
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
    tool: 'account.sign_in',
    account: input.account,
    reply: sorted.reply,
    heldSecrets: held,
  });

  // the first sign-in that the site took makes a pending entry ready
  if (sorted.reply.ok && sorted.reply.isNavigated && entry.state === 'pending') {
    await run.options.service.readyEntry(input.account);
  }

  return redactHeldResult(
    run.options.service.guard,
    pickFillResult(sorted.reply, {
      tool: 'account.sign_in',
      tab: input.tab,
      account: input.account,
      isAssistantOwned: entry.isAssistantOwned,
      isMailOn: run.options.isMailOn,
      ownerName: run.options.ownerName,
    }),
    held,
  );
}
