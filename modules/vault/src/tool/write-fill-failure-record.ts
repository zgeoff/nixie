import { sortCallResult } from '@heynixie/connectors/computer';
import type { FillReply } from '@heynixie/wire/computer';
import type { AttemptRun } from './attempt-run';

export interface FillFailureFacts {
  readonly tool: string;
  readonly account: string | null;
  readonly reply: FillReply;

  // secrets that no entry holds yet or any more, which the dump must still leave out
  readonly extraSecrets: readonly string[];
}

// Writes the `account.fill_failed` record of a fill that refused with a report or left the page
// where it was, with the page dump of the tab. A dump that cannot be taken or written leaves the
// record with no dump, and never fails the call.
export async function writeFillFailureRecord(
  run: AttemptRun,
  facts: FillFailureFacts,
): Promise<void> {
  const report = pickFailureReport(facts.reply);

  if (report === undefined) {
    return;
  }

  const dump = await writeDump(run, facts).catch(() => null);

  await run.options.service.writeFillFailure({
    tool: facts.tool,
    account: facts.account,
    origin: facts.reply.origin,
    outcome: facts.reply.ok ? 'filled' : facts.reply.reason,
    report,
    dump,
  });
}

// The report of a failed fill: null for a page that stayed with no report, undefined for a fill that
// did not fail
function pickFailureReport(reply: FillReply) {
  if (reply.ok) {
    return reply.isNavigated ? undefined : reply.report;
  }

  return reply.report === null ? undefined : reply.report;
}

const dumpTimeoutMs = 60_000;

async function writeDump(run: AttemptRun, facts: FillFailureFacts): Promise<string | null> {
  const called = await run.options.computer.computer.call({
    timeoutMs: dumpTimeoutMs,
    ...run.scans,
    request: { op: 'inspect', tab: run.guestTab, kind: 'password', isDump: true },
  });

  const sorted = sortCallResult(called);

  if (
    sorted.kind === 'refused' ||
    sorted.reply.kind !== 'inspected' ||
    sorted.reply.dump === null
  ) {
    return null;
  }

  return run.options.service.writeDump(sorted.reply.dump, {
    guard: run.options.service.guard,
    extra: facts.extraSecrets,
  });
}
