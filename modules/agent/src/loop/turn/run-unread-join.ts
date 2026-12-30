import { readThreadRecords } from '../state/read-thread-records.ts';
import { buildTurnTally } from './build-turn-tally.ts';
import { pickBatch } from './pick-batch.ts';
import { hasStartedFresh } from './pick-current-transcript.ts';
import type { OpenTurn } from './pick-step.ts';
import { collectOpenTurn } from './pick-step.ts';
import { pickTurnRoom } from './pick-turn-room.ts';
import { readFittingFiles } from './read-fitting-files.ts';
import type { StepRun, UnreadMessage } from './types.ts';
import { writeInputs } from './write-inputs.ts';
import { writeNews } from './write-news.ts';

// joined: the turn's records changed. none: nothing came. full: the turn takes nothing more for now, so
// whatever is unread waits. askedBy: the user's newest message that waits, and asks for a try at once.
export type Joined =
  | { readonly kind: 'joined' }
  | { readonly kind: 'none' }
  | {
      readonly kind: 'full';
      readonly askedBy: string | null;
    };

// Adds the messages that came since the turn opened, as many as its next request has room for, pictures
// included. They come with the news since the model was last told, as a turn's first do.
export async function runUnreadJoin(run: StepRun, open: OpenTurn): Promise<Joined> {
  const step = run.thread.step;
  const turnID = open.turnID;
  const room = pickTurnRoom(open.records);

  const unread = await step.readUnread();

  const oldest = unread.find((message) => message.text !== null);
  const isLeft = oldest !== undefined && oldest.seq < room.leftBeforeSeq;

  if (room.count === 0 || isLeft) {
    return buildFull(run, open, unread);
  }

  if (unread.length === 0) {
    return { kind: 'none' };
  }

  const files = await readFittingFiles(run, unread, {
    held: buildTurnTally(open.records),
    isOpening: false,
  });

  if (oldest !== undefined && !files.fittingIDs.has(oldest.messageID)) {
    return buildFull(run, open, unread);
  }

  const definitions = await run.readDefinitions();

  return run.ctx.write(async (tx) => {
    // The user may have started afresh or interrupted the turn since its records were read, and then
    // these messages are for the next one.
    const records = await readThreadRecords(tx, run.thread.threadID, run.allRecords);

    const turn = collectOpenTurn(records)?.records ?? [];

    if (hasStartedFresh(turn) || turn.some((record) => record.kind === 'interrupt')) {
      return { kind: 'joined' };
    }

    const opening = turn.find((record) => record.kind === 'input');

    const audience = await run.thread.readAudience?.(tx.wired);

    if (
      audience !== undefined &&
      audience !== null &&
      (opening?.kind !== 'input' ||
        opening.membershipVersion !== audience.membershipVersion ||
        opening.audienceMembershipIDs === undefined ||
        audience.membershipIDs.length !== opening.audienceMembershipIDs.length ||
        !audience.membershipIDs.every(
          (membershipID) => opening.audienceMembershipIDs?.includes(membershipID) === true,
        ))
    ) {
      return { kind: 'full', askedBy: null };
    }

    const batch = pickBatch(unread, room.count, files.fittingIDs);
    const messages = batch.messages;
    const hasWords = messages.some((message) => message.text !== null);

    await step.take(tx.wired, messages);

    if (hasWords) {
      await writeNews(tx, run, { turnID, messages, unread, audience }, definitions);
    }

    await writeInputs(tx, run.thread, {
      turnID,
      ...batch,
      zone: run.runtime.timeZone,
      kept: files.kept,
    });

    return { kind: hasWords ? 'joined' : 'none' };
  });
}

function buildFull(run: StepRun, open: OpenTurn, unread: readonly UnreadMessage[]) {
  const started = open.records.findLast((record) => record.kind === 'request-started');

  // One that was waiting as the newest request went out asks for no other.
  const asking = unread.findLast(
    (message) =>
      message.isFromUser &&
      message.wakesAtMs !== null &&
      message.wakesAtMs <= run.ctx.atMs &&
      message.seq > (started?.seq ?? 0),
  );

  return { kind: 'full', askedBy: asking?.messageID ?? null } as const;
}
