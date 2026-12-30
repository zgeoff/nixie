import { z } from 'zod';
import type { BuiltLoop } from '../build-loop-feature.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import { collectInspectedRequests } from './collect-inspected-requests.ts';
import { pickReplyRequest } from './pick-reply-request.ts';
import { readReconstruction } from './read-reconstruction.ts';
import { readRecordedRequest } from './read-recorded-request.ts';
import type { RequestInspector } from './types.ts';

const agentName = z.object({ agentName: z.string() });

export function buildRequestInspector(
  loop: Pick<BuiltLoop, 'readPort'>,
  scrubText: (text: string) => string,
): RequestInspector {
  return {
    readReport: (wired, requestID, turnID) =>
      loop.readPort(wired, async (tx) => {
        const request = await readRecordedRequest(tx, requestID, turnID);

        return request === null
          ? null
          : {
              origin: {
                inboxID: request.threadID,
                requestID: request.started.requestID,
                turnID: request.started.turnID,
              },
              startedSeq: request.started.seq,
              requests: collectInspectedRequests(request.records, request.started.turnID),
            };
      }),
    readAgentName: (wired, origin) =>
      loop.readPort(wired, async (tx) => {
        const request = await readRecordedRequest(tx, origin.requestID, origin.turnID);

        if (request === null || request.threadID !== origin.inboxID) {
          return null;
        }

        const payloads = await tx.readPayloads([request.started.eventID]);

        const payload = payloads.get(request.started.eventID);

        return payload?.kind === 'present'
          ? (agentName.safeParse(payload.payload).data?.agentName ?? null)
          : null;
      }),
    readReply: (wired, inboxID, reference) =>
      loop.readPort(wired, async (tx) => {
        const records = await readThreadRecords(tx, inboxID);

        return pickReplyRequest(records, reference);
      }),
    readTurn: (wired, inboxID, turnID) =>
      loop.readPort(wired, async (tx) => {
        const records = await readThreadRecords(tx, inboxID);

        return collectInspectedRequests(records, turnID);
      }),
    reconstruct: (wired, options) =>
      loop.readPort(wired, async (tx) => {
        const origin = options.origin;

        const request = await readRecordedRequest(tx, origin.requestID, origin.turnID);

        if (request === null || request.threadID !== origin.inboxID) {
          return { kind: 'unavailable' };
        }

        const result = await readReconstruction(tx, request, options.version, (sources) =>
          options.mayInspectSources(wired, options.asker, origin, sources),
        );

        return result.kind === 'reconstructed'
          ? { ...result, body: scrubText(result.body) }
          : result;
      }),
  };
}
