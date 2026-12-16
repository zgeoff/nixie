import { sortCallResult } from '@heynixie/connectors/computer';
import type { makeActionScans } from '@heynixie/connectors/computer';
import type { GuardedValue } from '@heynixie/vault';
import type { ComputerReply, PageDump } from '@heynixie/wire/computer';
import type { PayToolOptions } from './types';

export interface PayFailure {
  readonly account: string;
  readonly guestTab: string;
  readonly scans: ReturnType<typeof makeActionScans>;

  // the card's number and code, which the record and the dump leave out
  readonly heldSecrets: readonly GuardedValue[];
}

type FillReply = Extract<ComputerReply, { kind: 'filled' | 'fill-refused' }>;

// Writes the `account.fill_failed` record of a card fill that refused with a report or left the page
// where it was, with the tab's page dump and no screenshot. A dump that cannot be taken never fails
// the call.
export async function writePayFailure(
  options: PayToolOptions,
  failure: PayFailure,
  reply: FillReply,
): Promise<void> {
  const report = pickFailureReport(reply);

  if (report === undefined) {
    return;
  }

  const dump = await readDump(options, failure).catch(() => null);

  await options.service.writeFillFailure(
    {
      tool: 'wallet.pay',
      account: failure.account,
      origin: reply.origin,
      outcome: reply.ok ? 'filled' : reply.reason,
      stoppedAt: reply.ok ? null : reply.stoppedAt,
      report,
      dump,
    },
    { guard: options.service.guard, extra: failure.heldSecrets },
  );
}

// null for a page that stayed with no report, undefined for a fill that did not fail
function pickFailureReport(reply: FillReply) {
  if (reply.ok) {
    return reply.isNavigated ? undefined : reply.report;
  }

  return reply.report ?? undefined;
}

const dumpTimeoutMs = 60_000;

async function readDump(options: PayToolOptions, failure: PayFailure): Promise<PageDump | null> {
  const called = await options.computer.computer.call({
    timeoutMs: dumpTimeoutMs,
    ...failure.scans,
    request: {
      op: 'inspect',
      tab: failure.guestTab,
      kind: 'card',
      isDump: true,
    },
  });

  const sorted = sortCallResult(called);

  return sorted.kind === 'refused' || sorted.reply.kind !== 'inspected' ? null : sorted.reply.dump;
}
