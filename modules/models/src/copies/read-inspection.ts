import { readCopyKey } from './read-copy-key.ts';
import { readInspectionPermission } from './read-inspection-permission.ts';
import type { RequestInspection } from './request-inspection-schema.ts';
import type { InspectionLookup, InspectionTx, PreparedInspection } from './types.ts';

export async function readInspection<Input>(
  lookup: InspectionLookup<Input>,
  tx: InspectionTx,
  input: Input,
  prepared: PreparedInspection,
): Promise<RequestInspection | null> {
  const selected = await lookup.resolve(tx, input);

  const inspection = lookup.inspection;

  const authorized =
    selected === null ? null : await readInspectionPermission(tx, inspection, selected);

  if (authorized === null || authorized.origin.requestID !== prepared.selected.requestID) {
    return null;
  }

  const { origin, startedSeq, ...report } = authorized;

  const laterPeerMessages = await inspection.readLaterPeerMessages?.(
    tx.wired,
    tx.action,
    origin,
    startedSeq,
  );

  const facts = {
    ...report,
    turnID: origin.turnID,
    requestID: origin.requestID,
    ...(laterPeerMessages === null || laterPeerMessages === undefined ? {} : { laterPeerMessages }),
  };

  const copy = prepared.copy;
  const key = copy.kind === 'read' ? await readCopyKey(tx, origin.requestID) : null;

  if (copy.kind === 'read' && key !== null && key !== 'damaged') {
    return {
      ...facts,
      source: 'copy',
      body: new TextDecoder('utf-8', { ignoreBOM: true }).decode(copy.bytes),
      gaps: [],
    };
  }

  const history = await inspection.requests.reconstruct(tx.wired, {
    asker: tx.action,
    origin,
    mayInspectSources: inspection.mayInspectSources,
    version: inspection.version,
  });

  if (history.kind === 'denied') {
    return null;
  }

  const gaps = copy.kind === 'damaged' || key === 'damaged' ? ['Saved copy unreadable'] : [];

  return history.kind === 'reconstructed'
    ? { ...facts, source: 'reconstructed', body: history.body, gaps: [...gaps, ...history.gaps] }
    : {
        ...facts,
        source: 'unavailable',
        body: null,
        gaps: [...gaps, 'Original request details unavailable'],
      };
}
