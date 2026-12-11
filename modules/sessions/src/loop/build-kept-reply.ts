import type { Definitions, RecordInput } from '@heynixie/log/records';
import { modelReplyCodec } from '@heynixie/models';
import type { ToolRunModel } from '@heynixie/tools/definition';

export interface KeptReply {
  readonly model: ToolRunModel;
  readonly messageID: string;
  readonly runID: string;
  readonly definitions: Definitions;
  readonly text: string;
}

export function buildKeptReply(reply: KeptReply): RecordInput {
  const payload = modelReplyCodec.parse({
    ...reply.model,
    messageID: reply.messageID,
    runID: reply.runID,
    isKept: true,
  });

  return {
    kind: modelReplyCodec.kind,
    definitions: reply.definitions,
    payload: modelReplyCodec.encode(payload),
    erasable: { text: reply.text },
  };
}
