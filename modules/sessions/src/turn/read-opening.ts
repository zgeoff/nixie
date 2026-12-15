import { ownerMessageCodec } from '@heynixie/tasks/inbox';
import type { StepInput, TaskBrief } from '@heynixie/tasks/task';
import { renderSystemMessage } from '@heynixie/wire/text';
import { formatMessageTime } from '../message/format-message-time';
import { buildSurroundingsStatus } from '../session/build-surroundings-status';
import type { BriefPlace } from '../session/pick-brief-place';
import type { SessionOpening } from '../session/read-session-opening';
import { readSessionOpening } from '../session/read-session-opening';
import type {
  ConversationRun,
  MessageTimeOptions,
  SessionDefinitions,
  SessionStart,
} from '../types';
import type { TurnContext } from './read-turn-context';

export interface SessionTurn {
  readonly run: ConversationRun;
  readonly input: StepInput;
  readonly definitions: SessionDefinitions;
  readonly context: TurnContext;

  readonly taskState: string | null;

  // the task's own brief, or null for a task with none
  readonly brief: TaskBrief | null;

  // where the turn puts the brief of a definition's task run
  readonly briefPlace: BriefPlace;

  // the blocks of the task run that the opening of a rebuilt or compacted session pins, so the
  // preamble holds none
  readonly openingRunBlocks: string | null;

  // whether the task has opened no session yet
  readonly isFirstSession: boolean;

  readonly invalidatedThrough: number;

  // the wait notices in the inbox that an earlier turn's opening told
  readonly toldWaitNotices: ReadonlySet<number>;

  readonly signal: AbortSignal;
}

export interface OpeningOptions {
  // the text of a summary not yet stored, which the opening holds alone
  readonly summary?: string;

  // Messages from this sequence on stay out of the recent turns, beside those of the step's inbox,
  // because the transcript carries them whole.
  readonly beforeSequence?: number;
}

export async function readOpening(
  turn: SessionTurn,
  start: SessionStart,
  times: MessageTimeOptions,
  options: OpeningOptions = {},
): Promise<SessionOpening> {
  const index = turn.run.memory === undefined ? null : await turn.run.memory().readIndex();

  return readSessionOpening(turn.run.context, {
    taskID: turn.input.taskID,
    start,
    beforeSequence: Math.min(
      Number.MAX_SAFE_INTEGER,
      options.beforeSequence ?? Number.MAX_SAFE_INTEGER,
      ...turn.input.inbox.map((record) => record.sequence),
    ),
    ...(turn.run.sinceSequence === undefined ? {} : { afterSequence: turn.run.sinceSequence }),
    rebuildTokens: turn.run.memorySettings.rebuildTokens,
    recentTokens: turn.run.compaction.recentTokens,
    times,
    zone: findNewestZone(turn.input.inbox),
    pinnedMemory: turn.context.pinnedMemory,
    index,
    brief: turn.brief,
    briefPlace: turn.briefPlace,
    runBlocks: turn.openingRunBlocks,
    isFirstSession: turn.isFirstSession,
    messaging: turn.run.messaging,
    inbox: turn.input.inbox,
    model: turn.run.profile.profile.model,
    status:
      turn.run.frame.kind === 'conversation'
        ? [...turn.run.status, buildSurroundingsStatus(turn)]
        : turn.run.status,
    ...(turn.run.readTurnNote === undefined ? {} : { readTurnNote: turn.run.readTurnNote }),
    ...(options.summary === undefined ? {} : { summary: options.summary }),
  });
}

function findNewestZone(inbox: StepInput['inbox']): string | null {
  const message = inbox.findLast((record) => record.kind === 'owner_message');

  const zone =
    message === undefined
      ? undefined
      : ownerMessageCodec.tryDecodePartial(message.payload)?.timeZone;

  return zone ?? null;
}

export function renderStateBlock(turn: SessionTurn, times: MessageTimeOptions): readonly string[] {
  if (turn.taskState === null) {
    return [];
  }

  const at = formatMessageTime(times.now, null, times);

  return [renderSystemMessage({ type: 'task-state', at, body: turn.taskState })];
}
