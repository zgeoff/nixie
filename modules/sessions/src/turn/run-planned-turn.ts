import { ownerMessageCodec } from '@heynixie/tasks/inbox';
import type { StepInput, TaskBrief } from '@heynixie/tasks/task';
import type { SessionPoint } from '@heynixie/wire/guest';
import { renderSystemMessage } from '@heynixie/wire/text';
import { formatMessageTime } from '../message/format-message-time';
import { buildSurroundingsStatus } from '../session/build-surroundings-status';
import type { BriefPlace } from '../session/pick-brief-place';
import type { OpeningRecord, SessionOpening } from '../session/read-session-opening';
import { readSessionOpening } from '../session/read-session-opening';
import type { CompletedTurn } from '../step/build-step-result';
import type {
  ConversationRun,
  MessageTimeOptions,
  SessionDefinitions,
  SessionStart,
} from '../types';
import type { TurnContext } from './read-turn-context';
import { runLiveTurn } from './run-live-turn';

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

  // the key of the session the turn runs on, which each of its tool calls carries: a new one for a
  // new session, which its opening record keeps
  readonly sessionKey: string;

  readonly signal: AbortSignal;
}

export type TurnSession =
  | { readonly resume: SessionPoint }
  | { readonly resume: null; readonly start: SessionStart };

export interface PlannedTurn {
  readonly completed: CompletedTurn;

  readonly opening: OpeningRecord | null;
}

export async function runPlannedTurn(
  turn: SessionTurn,
  session: TurnSession,
): Promise<PlannedTurn> {
  const times = { defaultZone: turn.run.defaultZone, now: new Date(turn.run.context.clock.now()) };
  const opening = session.resume === null ? await readOpening(turn, session.start, times) : null;

  const completed = await runLiveTurn(turn.run, turn.input, {
    resume: session.resume,
    systemPrompt: turn.context.systemPrompt,
    preamble: [
      ...(opening?.blocks ?? []),
      ...renderStateBlock(turn, times),
      ...turn.context.preamble,
    ],
    signal: turn.signal,
    times,
    view: { messaging: turn.run.messaging, wake: turn.input.wake },
    session: { key: turn.sessionKey, invalidatedThrough: turn.invalidatedThrough },
    toldWaitNotices: turn.toldWaitNotices,
    surroundingsVersion: opening?.record.status['surroundings'] ?? 0,
    openingSources: opening?.sources ?? [],
  });

  turn.signal.throwIfAborted();

  return { completed, opening: opening?.record ?? null };
}

// `summary` is the text of a summary not yet stored, which the opening holds alone
export async function readOpening(
  turn: SessionTurn,
  start: SessionStart,
  times: MessageTimeOptions,
  summary?: string,
): Promise<SessionOpening> {
  const index = turn.run.memory === undefined ? null : await turn.run.memory().readIndex();

  return readSessionOpening(turn.run.context, {
    taskID: turn.input.taskID,
    start,
    beforeSequence: Math.min(
      Number.MAX_SAFE_INTEGER,
      ...turn.input.inbox.map((record) => record.sequence),
    ),
    ...(turn.run.sinceSequence === undefined ? {} : { afterSequence: turn.run.sinceSequence }),
    rebuildTokens: turn.run.memorySettings.rebuildTokens,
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
    ...(summary === undefined ? {} : { summary }),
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
