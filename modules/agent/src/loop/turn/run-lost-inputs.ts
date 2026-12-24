import { pick } from '@zgeoff/std';
import { collectLostInputs } from './collect-lost-inputs.ts';
import type { MessageInput } from './collect-lost-inputs.ts';
import { pickHistoryAnchor } from './pick-history-anchor.ts';
import type { OpenTurn } from './pick-step.ts';
import { readCurrentWords } from './read-current-words.ts';
import { readHasLostName } from './read-has-lost-name.ts';
import { readThreadMessages } from './read-thread-messages.ts';
import type { StepRun } from './types.ts';
import { writeInputs } from './write-inputs.ts';

// Keeps again each message that the open turn lost its copy of while the message stayed, as when a file
// that a late result names is forgotten. So the model still hears of it, without the name. Returns
// whether the turn's records may have changed.
export async function runLostInputs(run: StepRun, turn: OpenTurn): Promise<boolean> {
  const lost = await readLivingInputs(run, collectLostInputs(turn.records));

  if (lost.length === 0) {
    return false;
  }

  const byID = new Map(lost.map((input) => [input.messageID, input]));

  const past = await readThreadMessages(run, pickHistoryAnchor(run.records), [...byID.keys()]);

  const messages = past.filter((message) => byID.has(message.messageID) && message.text !== null);

  return run.ctx.write(async (tx) => {
    const isStale = await readHasLostName(tx, run, messages);

    if (isStale) {
      return true;
    }

    const current = await readCurrentWords(tx, messages);

    const kept = current.filter((message) => message.text !== null);

    for (const message of kept) {
      const input = byID.get(message.messageID);

      if (input !== undefined) {
        const wokeAtMs = input.wokeAtMs;

        await writeInputs(tx, run.thread, {
          turnID: turn.turnID,
          messages: [
            {
              ...message,
              ...(wokeAtMs === undefined ? {} : { dueAtMs: wokeAtMs }),
              wakesAtMs: wokeAtMs ?? null,
              seq: input.seq,
              isFromUser: wokeAtMs === undefined,
              endsBatch: input.endsBatch === true,
            },
          ],
          isEnded: input.endsBatch === true,
          zone: run.runtime.timeZone,
          gaps: pick(input, ['sinceTurnMs', 'sinceOwnerMs']),
          kept: new Map([[message.messageID, pick(input, ['files', 'pictures'])]]),
          isReadAgain: true,
        });
      }
    }

    return kept.length > 0;
  });
}

function readLivingInputs(
  run: StepRun,
  lost: readonly MessageInput[],
): Promise<readonly MessageInput[]> {
  if (lost.length === 0) {
    return Promise.resolve([]);
  }

  return run.ctx.read(async (tx) => {
    const living: MessageInput[] = [];

    for (const input of lost) {
      const isErased = await tx.readIsErased(input.source);

      if (!isErased) {
        living.push(input);
      }
    }

    return living;
  });
}
