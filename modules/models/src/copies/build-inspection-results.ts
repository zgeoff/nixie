import type { LiveToolResults } from '@heynixie/agent';
import type { ReadTx, WiredReadPort } from '@heynixie/kernel';
import type { ModelsScope } from '../types.ts';
import { INSPECTION_TOOLS } from './constants.ts';
import { INSPECTION_REFERENCE_SCHEMA } from './inspection-reference-schema.ts';
import { readInspection } from './read-inspection.ts';
import { readPreparedInspection } from './read-prepared-inspection.ts';
import type { InspectionLookup } from './types.ts';

interface ReplyInput {
  readonly messageID: string;
}

interface RequestInput {
  readonly turnID: string;
  readonly requestID: string;
}

export function buildInspectionResults(
  readInModels: WiredReadPort<[], ReadTx<ModelsScope>>,
  reply: InspectionLookup<ReplyInput>,
  request: InspectionLookup<RequestInput>,
): LiveToolResults {
  const unavailable = {
    text: 'You cannot open the input for this model request.',
    isError: true,
    body: null,
  };

  return {
    operations: new Map(
      Object.values(INSPECTION_TOOLS).map((tool) => [tool.toolName, tool.operation]),
    ),
    read: async (operation, reference, asker, transactions) => {
      if (!asker.mayUse(operation)) {
        return unavailable;
      }

      const parsed = INSPECTION_REFERENCE_SCHEMA.safeParse(reference);

      if (!parsed.success || parsed.data.actorID !== asker.actor.id) {
        return unavailable;
      }

      if (
        operation !== INSPECTION_TOOLS.reply.operation &&
        operation !== INSPECTION_TOOLS.request.operation
      ) {
        return unavailable;
      }

      const canonical = { turnID: parsed.data.turnID, requestID: parsed.data.requestID };
      const messageID = parsed.data.messageID;

      const lookup: InspectionLookup<RequestInput> = {
        ...request,
        resolve: async (tx, input) => {
          if (operation === INSPECTION_TOOLS.request.operation && messageID === undefined) {
            return request.resolve(tx, input);
          }

          if (operation !== INSPECTION_TOOLS.reply.operation || messageID === undefined) {
            return null;
          }

          const picked = await reply.resolve(tx, { messageID });

          return picked?.requestID === canonical.requestID && picked.turnID === canonical.turnID
            ? picked
            : null;
        },
      };

      const read: Parameters<typeof readPreparedInspection<RequestInput>>[2]['read'] = (work) =>
        transactions.read(async (wired) => {
          const tx = await readInModels(wired);

          return work(tx);
        });

      const prepared = await readPreparedInspection(lookup, canonical, { read, action: asker });

      if (prepared === null) {
        return unavailable;
      }

      const inspected = await read(async (tx) => {
        const allowed = await request.inspection.mayDeliverReference?.(tx.wired, asker, operation, {
          ...canonical,
          ...(messageID === undefined ? {} : { messageID }),
        });

        return allowed === false
          ? null
          : readInspection(lookup, { ...tx, action: asker }, canonical, prepared);
      });

      if (inspected === null) {
        return unavailable;
      }

      const { body, ...report } = inspected;

      return { text: JSON.stringify(report), body, isError: false };
    },
  };
}
