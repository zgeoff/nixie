import type { LoopRecord } from '../state/types.ts';
import { isWordedKind } from '../turn/is-worded-kind.ts';
import { parseOpened } from '../turn/parse-opened.ts';
import { MODEL_WORDED_KINDS } from '../turn/read-payloads.ts';
import type { Opened, OpenedPayloads } from '../turn/types.ts';
import { MISSING_TEXT } from './constants.ts';

export interface FilledWords {
  readonly payloads: OpenedPayloads;

  // Some record's words are gone.
  readonly isMissing: boolean;
}

// Puts a stand-in where words are gone and the request would otherwise skip the record without a
// trace. recent holds the messages from before a summary.
export function fillMissingWords(
  records: readonly LoopRecord[],
  recent: ReadonlySet<LoopRecord>,
  payloads: OpenedPayloads,
): FilledWords {
  const missing = records.filter(
    (record) => MODEL_WORDED_KINDS.has(record.kind) && !hasWords(record, payloads),
  );

  const standIns = missing.flatMap((record) => {
    const standIn = buildStandIn(record, recent.has(record));

    return standIn === null ? [] : [[record.eventID, standIn] as const];
  });

  return {
    payloads: new Map([...payloads, ...standIns]),
    isMissing: missing.length > 0,
  };
}

function hasWords(record: LoopRecord, payloads: OpenedPayloads): boolean {
  const kind = `agent.${record.kind}`;

  if (record.erased || !isWordedKind(kind)) {
    return false;
  }

  return parseOpened(kind, payloads.get(record.eventID))?.kind === 'present';
}

// The request's builder says on its own that a message, an answer or a result is gone, except of a
// message from before a summary.
function buildStandIn(record: LoopRecord, isRecent: boolean): Opened | null {
  if (record.kind === 'context') {
    return present({ blocks: [{ title: 'Context', text: MISSING_TEXT }] });
  }

  if (record.kind === 'news') {
    return present({
      tools: [],
      items: [{ atMs: record.atMs, text: MISSING_TEXT, isLiveOnly: false }],
    });
  }

  if (record.kind === 'heads-up' || record.kind === 'task-state') {
    return present({ text: MISSING_TEXT });
  }

  // The builder reads an input it can't open as {}, which would say that the model sent no arguments.
  if (record.kind === 'tool-use-input') {
    return present({ input: { [MISSING_TEXT]: null } });
  }

  if (!isRecent) {
    return null;
  }

  if (record.kind === 'input') {
    return present({ text: MISSING_TEXT });
  }

  return present({
    message: {
      role: 'assistant',
      content: [{ type: 'text', text: MISSING_TEXT }],
      source: { provider: '', api: '', model: '' },
    },
  });
}

function present(payload: Extract<Opened, { kind: 'present' }>['payload']): Opened {
  return { kind: 'present', payload };
}
