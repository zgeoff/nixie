import type { ExportAnswer } from '@heynixie/contract/host';
import { P, match } from 'ts-pattern';
import type { NixieHost } from '../start/open-nixie-host.ts';

// Asks the host for the export as the host command, so the rules judge it, and says what came of it
// in the host contract's words.
export async function runLogExport(
  hostCommands: Pick<NixieHost['hostCommands'], 'act'>,
  path: string,
): Promise<ExportAnswer> {
  const result = await hostCommands.act('log.export', { path });

  return match(result)
    .returnType<ExportAnswer>()
    .with({ kind: 'done' }, (done) => ({
      kind: 'written',
      events: done.value.events,
      gaps: done.value.gaps,
      withheld: done.value.withheld,
    }))
    .with({ kind: 'asked' }, () => ({ kind: 'asked' }))
    .with({ kind: 'refused' }, (refused) => ({ kind: 'refused', ...refused.refusal }))
    .with({ kind: 'denied' }, (denied) => ({
      kind: 'refused',
      reason: 'denied',
      detail: denied.reason.text,
    }))
    .with({ kind: 'failed' }, (failed) => ({
      kind: 'refused',
      reason: 'failed',
      detail: failed.reason,
    }))
    .with({ kind: 'stopped' }, () => ({
      kind: 'refused',
      reason: 'failed',
      detail: `nixie stopped before the export ended. Check ${path} before you retry`,
    }))
    .with(P._, (other) => {
      throw new Error(`log.export answered ${other.kind}`);
    })
    .exhaustive();
}
