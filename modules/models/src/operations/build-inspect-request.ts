import { z } from 'zod';
import { buildInspectionOperation } from '../copies/build-inspection-operation.ts';
import { INSPECTION_TOOLS } from '../copies/constants.ts';
import type { CopyPorts } from '../copies/create-copy-ports.ts';
import { INSPECTION_REFERENCE_SCHEMA } from '../copies/inspection-reference-schema.ts';
import { REQUEST_INSPECTION_SCHEMA } from '../copies/request-inspection-schema.ts';
import type { RequestInspection } from '../copies/request-inspection-schema.ts';
import type { InspectionLookup, ModelInspection } from '../copies/types.ts';

const INPUT = z.strictObject({
  turnID: z.string().describe('The turn that sent the request.'),
  requestID: z.string().describe('The request you want to see.'),
});

const DESCRIPTION =
  'Shows what a model was sent for one request, with how it ended. Use it to see an earlier request in a turn or one that has no reply. For a reply by its message ID, use models_inspect_reply.';

export function buildInspectRequest(inspection: ModelInspection, copies: CopyPorts | null) {
  const lookup: InspectionLookup<z.infer<typeof INPUT>> = {
    inspection,
    copies,
    resolve: (_tx, input) => Promise.resolve(input),
  };

  return {
    lookup,
    client: buildInspectionOperation(lookup, {
      toolName: 'models_inspect_request_for_client',
      description: DESCRIPTION,
      input: INPUT,
      output: REQUEST_INSPECTION_SCHEMA,
      secret: { output: ['body'] },
      toOutput: (report) => report,
    }),
    tool: buildInspectionOperation(lookup, {
      toolName: INSPECTION_TOOLS.request.toolName,
      description: DESCRIPTION,
      input: INPUT,
      output: INSPECTION_REFERENCE_SCHEMA,
      toOutput: (report: RequestInspection, _input, asker) => {
        const { body: _, ...reference } = report;

        return { ...reference, actorID: asker.actor.id };
      },
    }),
  };
}
