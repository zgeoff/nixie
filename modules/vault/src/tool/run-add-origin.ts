import { sortCallResult } from '@heynixie/connectors/computer';
import type { DirectResult } from '@heynixie/tools/definition';
import { z } from 'zod';
import type { AttemptRun } from './attempt-run';
import { refuseAccount } from './refuse-account';

const addOriginArguments = z.object({ tab: z.string().min(1), account: z.string().min(1) });
const originTimeoutMs = 30_000;

// Adds the origin the tab shows to the entry, when the tab still shows the one the owner approved
// and the entry is still the version they approved
export async function runAddOrigin(run: AttemptRun): Promise<DirectResult> {
  const input = addOriginArguments.parse(run.attempt.arguments);

  const called = await run.options.computer.computer.call({
    timeoutMs: originTimeoutMs,
    ...run.scans,
    request: { op: 'origin', tab: run.guestTab },
  });

  const live = sortCallResult(called);

  if (live.kind === 'refused') {
    return live.result;
  }

  if (live.reply.kind !== 'origin') {
    return refuseAccount('COMPUTER_FAILED', 'the browser answered with the wrong kind of reply');
  }

  if (live.reply.origin !== run.expectation.origin) {
    return refuseAccount(
      'ORIGIN_MISMATCH',
      'the tab moved to another origin since the owner approved, so no origin was added',
      { origin: live.reply.origin },
    );
  }

  const added = await run.options.service.addOrigin({
    account: input.account,
    origin: run.expectation.origin,
    version: run.expectation.version,
  });

  if (added.kind === 'added') {
    return { result: { account: input.account, origins: [...added.origins] } };
  }

  if (added.kind === 'known') {
    return refuseAccount('ORIGIN_KNOWN', `${input.account} holds this origin already`);
  }

  if (added.kind === 'not_found') {
    return refuseAccount('UNKNOWN_ACCOUNT', `no account has the ID ${input.account}`);
  }

  return refuseAccount(
    'ENTRY_CHANGED',
    `${input.account} changed after it was approved, so no origin was added. Ask again`,
  );
}
