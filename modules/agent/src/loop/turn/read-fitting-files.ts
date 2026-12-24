import type { PictureLimit } from '../../types.ts';
import { EVENTS_TYPE } from '../constants.ts';
import type { KeptFiles } from '../state/types.ts';
import { buildPictureTally } from './build-picture-tally.ts';
import { pickPictureBatch } from './pick-picture-batch.ts';
import type { BatchFacts } from './pick-picture-batch.ts';
import { pickPictureLimit } from './pick-picture-limit.ts';
import { readKeptFiles } from './read-kept-files.ts';
import type { StepRun, UnreadMessage } from './types.ts';

export interface FittingFiles {
  // The messages whose pictures fit beside those before them, by ID.
  readonly fittingIDs: ReadonlySet<string>;

  // The files of each of them, by the message's ID.
  readonly kept: ReadonlyMap<string, KeptFiles>;
}

export interface FittingFacts extends Pick<BatchFacts, 'held'> {
  // The turn opens with these, so the oldest that shows goes in whatever pictures it holds. One that passes
  // the limit alone then fails the turn, and holds up nothing behind it.
  readonly isOpening: boolean;
}

// The files of the unread messages, each read once, up to the first message whose pictures don't fit.
export async function readFittingFiles(
  run: StepRun,
  unread: readonly UnreadMessage[],
  facts: FittingFacts,
): Promise<FittingFiles> {
  const kept = new Map<string, KeptFiles>();

  const limit = unread.some((message) => hasFiles(message)) ? await readPictureLimit(run) : null;
  const tallies: PictureLimit[] = [];

  const oldestIndex = unread.findIndex(
    (message) => message.text !== null && message.messageType !== EVENTS_TYPE,
  );

  const minimum = facts.isOpening ? oldestIndex + 1 : 0;

  for (const message of unread) {
    if (message.text !== null && hasFiles(message)) {
      const files = await readKeptFiles(run, message, true);

      kept.set(message.messageID, files);
    }

    tallies.push(buildPictureTally(kept.get(message.messageID) ?? {}));

    if (limit !== null) {
      const size = pickPictureBatch(tallies, { held: facts.held, limit, minimum });

      if (size.isFull) {
        return { fittingIDs: collectIDs(unread.slice(0, size.count)), kept };
      }
    }
  }

  return { fittingIDs: collectIDs(unread), kept };
}

function hasFiles(message: UnreadMessage): boolean {
  return (message.files ?? []).length > 0 || (message.pictures ?? []).length > 0;
}

// No model is read while no turn is open, and one that can't be reached yet names no limit.
async function readPictureLimit(run: StepRun): Promise<PictureLimit | null> {
  if (run.runtime.model !== null) {
    return run.runtime.pictureLimit;
  }

  const found = await run.runtime.readModel(null);

  const model = found.kind === 'ready' ? found.pictures : undefined;

  return pickPictureLimit(model, run.runtime.threadPictureLimit);
}

function collectIDs(messages: readonly UnreadMessage[]): ReadonlySet<string> {
  return new Set(messages.map((message) => message.messageID));
}
