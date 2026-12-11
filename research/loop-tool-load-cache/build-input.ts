import type { AnswerMessage, FrameInput } from '../../libs/wire/src/entries/loop/index.ts';
import type { Opening } from './build-opening.ts';

// What the host stores for one transcript, in the order it happened. A result answers the call at
// index `call` of the answer before it, and `loads` names the tools that result loads, as the
// design's result message holds them.
export type StoredRecord =
  | { readonly kind: 'answer'; readonly message: AnswerMessage }
  | {
      readonly kind: 'result';
      readonly call: number;
      readonly text: string;
      readonly loads?: readonly string[];
    };

// What the payload hook needs beside the body: the names of the deferred tools, and the names each
// result loads, keyed by the ID of the call that result answers.
export interface ToolShapes {
  readonly deferred: readonly string[];
  readonly loadsByCallID: Readonly<Record<string, readonly string[]>>;
}

// The frame input a new guest process gets, built from the opening and the stored records alone,
// as the host builds it for each step.
export function buildInput(opening: Opening, records: readonly StoredRecord[], cacheKey: string): FrameInput {
  return {
    cacheKey,
    system: opening.system,
    tools: [...opening.tools],
    messages: [
      { role: 'user', content: [{ type: 'text', text: opening.userText }] },
      ...records.map((record) =>
        record.kind === 'answer'
          ? record.message
          : {
              role: 'result' as const,
              call: record.call,
              isError: false,
              content: [{ type: 'text' as const, text: record.text }],
            },
      ),
    ],
  };
}

export function collectToolShapes(opening: Opening, records: readonly StoredRecord[]): ToolShapes {
  const loadsByCallID: Record<string, readonly string[]> = {};
  let calls: readonly string[] = [];

  for (const record of records) {
    if (record.kind === 'answer') {
      calls = record.message.content.flatMap((block) => (block.type === 'call' ? [block.id] : []));
      continue;
    }

    const callID = calls[record.call];

    if (record.loads !== undefined && callID !== undefined) {
      loadsByCallID[callID] = record.loads;
    }
  }

  return { deferred: opening.deferred, loadsByCallID };
}
