import { COPY_SUBJECT_TYPE, INSPECTION_TOOLS, READ_COPY_OPERATION } from './constants.ts';
import type {
  AuthorizedRequest,
  InspectionTx,
  ModelInspection,
  RequestSelection,
} from './types.ts';

export async function readInspectionPermission(
  tx: InspectionTx,
  inspection: ModelInspection,
  selected: RequestSelection,
  kind: 'inspection' | 'download' = 'inspection',
): Promise<AuthorizedRequest | null> {
  const uses = [{ type: COPY_SUBJECT_TYPE, id: selected.requestID }];
  const canReadCopy = tx.action.mayUse(READ_COPY_OPERATION, uses);

  const canInspect =
    kind === 'inspection' &&
    Object.values(INSPECTION_TOOLS).some((tool) => tx.action.mayUse(tool.operation, uses));

  if (!canReadCopy && !canInspect) {
    return null;
  }

  const report = await inspection.requests.readReport(
    tx.wired,
    selected.requestID,
    selected.turnID,
  );

  if (
    report === null ||
    (selected.inboxID !== undefined && report.origin.inboxID !== selected.inboxID)
  ) {
    return null;
  }

  if (!(await inspection.mayReadRequest(tx.wired, tx.action, report.origin, kind))) {
    return null;
  }

  const replyID =
    report.requests.find((request) => request.requestID === report.origin.requestID)?.replyID ??
    null;

  const agent = await inspection.readTurnAgent(tx.wired, tx.action, report.origin, {
    kind,
    replyID,
  });

  return agent === null ? null : { ...report, agent: selected.replyAuthorName ?? agent.name };
}
