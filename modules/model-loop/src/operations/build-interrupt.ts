import { operation } from '@heynixie/core';
import { LOOP_KINDS } from '../constants.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import { appendLoopEvent } from '../turn/append-loop-event.ts';
import { collectOpenTurn } from '../turn/pick-step.ts';
import type { InterruptInput, Interrupted } from '../types.ts';
import { parseThreadID } from './parse-thread-id.ts';

// Ends the thread's running turn. The record holds even across a restart, and the abort cuts a
// request already streaming; a request whose answer committed first keeps it.
export function buildInterrupt(active: ReadonlyMap<string, AbortController>) {
  return operation<InterruptInput, Interrupted>({
    parse(input) {
      const parsed = parseThreadID(input);

      return parsed.kind === 'valid'
        ? { kind: 'valid', input: { threadID: parsed.input } }
        : parsed;
    },
    run(tx, input) {
      const turn = collectOpenTurn(readThreadRecords(tx, input.threadID));

      if (turn === null) {
        return { kind: 'idle' };
      }

      appendLoopEvent(tx, input.threadID, LOOP_KINDS.interrupt, {
        open: { turnID: turn.turnID },
        payload: {},
      });

      active.get(input.threadID)?.abort();

      return { kind: 'interrupted' };
    },
  });
}
