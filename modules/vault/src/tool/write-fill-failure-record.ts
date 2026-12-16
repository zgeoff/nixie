import { sortCallResult } from '@heynixie/connectors/computer';
import type { GuardedValue } from '@heynixie/egress/credential';
import type { FillReply, PageDump } from '@heynixie/wire/computer';
import type { AttemptRun } from './attempt-run';

export interface FillFailureFacts {
  readonly tool: string;
  readonly account: string | null;
  readonly reply: FillReply;

  // every password the fill held, as read when it began, which the record and the dump leave out
  // even when the vault no longer holds it
  readonly heldSecrets: readonly GuardedValue[];
}

// Writes the `account.fill_failed` record of a fill that refused with a report or left the page
// where it was, with the tab's page dump. A dump that cannot be taken never fails the call.
export async function writeFillFailureRecord(
  run: AttemptRun,
  facts: FillFailureFacts,
): Promise<void> {
  const report = pickFailureReport(facts.reply);

  if (report === undefined) {
    return;
  }

  const dump = await readDump(run).catch(() => null);

  await run.options.service.writeFillFailure(
    {
      tool: facts.tool,
      account: facts.account,
      origin: facts.reply.origin,
      outcome: facts.reply.ok ? 'filled' : facts.reply.reason,
      stoppedAt: facts.reply.ok ? null : facts.reply.stoppedAt,
      report,
      dump,
    },
    { guard: run.options.service.guard, extra: facts.heldSecrets },
  );
}

// The report of a failed fill: null for a page that stayed with no report, undefined for a fill that
// did not fail
function pickFailureReport(reply: FillReply) {
  if (reply.ok) {
    return reply.isNavigated ? undefined : reply.report;
  }

  return reply.report ?? undefined;
}

const dumpTimeoutMs = 60_000;

async function readDump(run: AttemptRun): Promise<PageDump | null> {
  const called = await run.options.computer.computer.call({
    timeoutMs: dumpTimeoutMs,
    ...run.scans,
    request: { op: 'inspect', tab: run.guestTab, kind: 'password', isDump: true },
  });

  const sorted = sortCallResult(called);

  return sorted.kind === 'refused' || sorted.reply.kind !== 'inspected' ? null : sorted.reply.dump;
}
