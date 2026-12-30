import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { buildInspectionOperation } from '../copies/build-inspection-operation.ts';
import { INSPECTION_TOOLS } from '../copies/constants.ts';
import type { CopyPorts } from '../copies/create-copy-ports.ts';
import { INSPECTION_REFERENCE_SCHEMA } from '../copies/inspection-reference-schema.ts';
import { REQUEST_INSPECTION_SCHEMA } from '../copies/request-inspection-schema.ts';
import type { RequestInspection } from '../copies/request-inspection-schema.ts';
import type { InspectionLookup, ModelInspection } from '../copies/types.ts';

const DESCRIPTION =
  'Shows the model input behind a reply, with how the request ended. Use it to see what the model had when it answered. The result says whether nixie saved the input, reconstructed it, or could not recover it.';

export function buildInspectReply(inspection: ModelInspection, copies: CopyPorts | null) {
  const schema = z.strictObject({
    messageID: field
      .id(inspection.messageSubjectType)
      .describe('The reply whose model input you want to see.'),
  });

  const lookup: InspectionLookup<{ readonly messageID: string }> = {
    inspection,
    copies,
    resolve: async (tx, input) => {
      const reply = await inspection.resolveReply(tx.wired, tx.action, input.messageID);

      if (reply === null) {
        return null;
      }

      const selected = await inspection.requests.readReply(
        tx.wired,
        reply.inboxID,
        reply.reference,
      );

      return selected === null
        ? null
        : {
            ...selected,
            inboxID: reply.inboxID,
            ...(reply.replyAuthorName === undefined
              ? {}
              : { replyAuthorName: reply.replyAuthorName }),
          };
    },
  };

  return {
    lookup,
    client: buildInspectionOperation(lookup, {
      toolName: 'models_inspect_reply_for_client',
      description: DESCRIPTION,
      input: schema,
      output: REQUEST_INSPECTION_SCHEMA,
      secret: { output: ['body'] },
      toOutput: (report) => report,
    }),
    tool: buildInspectionOperation(lookup, {
      toolName: INSPECTION_TOOLS.reply.toolName,
      description: DESCRIPTION,
      input: schema,
      output: INSPECTION_REFERENCE_SCHEMA,
      toOutput: (report: RequestInspection, input, asker) => {
        const { body: _, ...reference } = report;

        return { ...reference, actorID: asker.actor.id, messageID: input.messageID };
      },
    }),
  };
}
