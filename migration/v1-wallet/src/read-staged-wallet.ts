import type { StagedStore } from '@heynixie/v1-import/extension';
import type { KeptEvent } from './collect-wallet-mismatches.ts';

const PAGE_SIZE = 1000;

// Every event of the wallet in the staged store, with its payload opened.
export function readStagedWallet(target: Pick<StagedStore, 'read'>): Promise<readonly KeptEvent[]> {
  return target.read(async (tx, log) => {
    const events: KeptEvent[] = [];
    let afterSeq = 0;

    for (;;) {
      const page = await log.read(tx, { afterSeq, limit: PAGE_SIZE });

      for (const event of page.filter((one) => one.kind.startsWith('wallet.'))) {
        const payload = await log.readPayload(tx, event.eventID);

        events.push({
          kind: event.kind,
          subjectID: event.subject.id,
          atMs: event.atMs,
          clear: event.clear,
          payload: payload.kind === 'present' ? payload.payload : null,
        });
      }

      const last = page.at(-1);

      if (last === undefined) {
        return events;
      }

      afterSeq = last.seq;
    }
  });
}
