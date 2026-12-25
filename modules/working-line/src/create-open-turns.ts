import type { LoopUpdate } from '@heynixie/agent';
import { NEXT_AFTER_MS } from './constants.ts';
import type { OpenTurn, WorkingLineOptions } from './types.ts';

export interface OpenTurns {
  // Hears each step of every thread's turn.
  readonly noteUpdate: (update: LoopUpdate) => void;

  // Each open turn that used a tool, may show a line, and has somebody watching.
  readonly listWatched: () => readonly OpenTurn[];

  // Whether this is still its thread's turn.
  readonly isOpen: (turn: OpenTurn) => boolean;
  readonly updateLine: (turn: OpenTurn, line: string | null) => void;

  // Ends the request that is out and takes the line away.
  readonly clear: (turn: OpenTurn) => void;
  readonly noteAsked: (threadID: string, atMs: number) => void;
  readonly readAskedAtMs: (threadID: string) => number | null;
}

// The turns that are open now, each with its line. A restart begins with none, and the next step of a
// turn brings it back.
export function createOpenTurns(
  options: Pick<WorkingLineOptions, 'watchers' | 'writeLine'>,
): OpenTurns {
  const turns = new Map<string, OpenTurn>();
  const askedAtMs = new Map<string, number>();

  const updateLine = (turn: OpenTurn, line: string | null) => {
    const hadNone = turn.line === null;

    turn.line = line;
    turn.isDueAgain = false;

    if (line !== null || !hadNone) {
      options.writeLine({ threadID: turn.threadID, value: line });
    }
  };

  const clear = (turn: OpenTurn) => {
    endAsk(turn);
    updateLine(turn, null);
  };

  const openTurn = (threadID: string, turnID: string): OpenTurn => {
    const before = turns.get(threadID);

    // A forget starts the turn over under the ID it had.
    if (before?.turnID === turnID) {
      return before;
    }

    if (before !== undefined) {
      clear(before);
    }

    const turn: OpenTurn = {
      threadID,
      turnID,
      start: null,
      changes: 0,
      askedChanges: 0,
      isQuiet: false,
      line: null,
      isDueAgain: false,
      asking: null,
    };

    turns.set(threadID, turn);

    return turn;
  };

  options.watchers.subscribe(() => {
    for (const turn of turns.values()) {
      if (options.watchers.read(turn.threadID) === 0) {
        endAsk(turn);
      } else {
        turn.isDueAgain = turn.line !== null;
      }
    }
  });

  return {
    noteUpdate: (update) => {
      if (update.kind === 'turn-ended') {
        const ended = turns.get(update.threadID);

        if (ended !== undefined) {
          turns.delete(update.threadID);

          clear(ended);
        }

        return;
      }

      const turn = openTurn(update.threadID, update.turnID);

      if (update.kind === 'call' || update.kind === 'call-ended') {
        turn.changes += 1;
      }
    },
    listWatched: () =>
      [...turns.values()].filter(
        (turn) => turn.changes > 0 && !turn.isQuiet && options.watchers.read(turn.threadID) > 0,
      ),
    isOpen: (turn) => turns.get(turn.threadID) === turn,
    updateLine,
    clear,
    noteAsked: (threadID, atMs) => {
      // An older one holds nothing back any more.
      for (const [id, askedAt] of askedAtMs) {
        if (askedAt + NEXT_AFTER_MS <= atMs) {
          askedAtMs.delete(id);
        }
      }

      askedAtMs.set(threadID, atMs);
    },
    readAskedAtMs: (threadID) => askedAtMs.get(threadID) ?? null,
  };
}

function endAsk(turn: OpenTurn): void {
  turn.asking?.abort();
  turn.asking = null;
}
