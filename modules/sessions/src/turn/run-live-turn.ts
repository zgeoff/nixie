import type { LogRecord } from '@heynixie/log/records';
import type { RuleSource } from '@heynixie/policy/rules';
import { buildStepRunID } from '@heynixie/tasks/runner';
import type { StepInput } from '@heynixie/tasks/task';
import { LeaseLostError, conversationTaskID } from '@heynixie/tasks/task';
import type { SkillSighting, SkillSightings, ToolSession } from '@heynixie/tools/definition';
import { makeSkillSightings } from '@heynixie/tools/definition';
import type { InboxMessage, SessionPoint } from '@heynixie/wire/guest';
import invariant from 'tiny-invariant';
import { renderHeldMessages } from '../held/render-held-messages';
import { decodeInboxUUID } from '../inbox/decode-inbox-uuid';
import { makeGapReader } from '../inbox/make-gap-reader';
import { readLiveInbox } from '../inbox/read-live-inbox';
import { renderToldWaitNotices } from '../inbox/render-told-wait-notices';
import { buildStepPolicyFrame } from '../step/build-step-policy-frame';
import type { CompletedTurn, WaitTelling } from '../step/build-step-result';
import { collectRecordSources } from '../step/collect-record-sources';
import { takeSources } from '../step/take-sources';
import { makeImageReserver } from '../task/make-image-reserver';
import { makeImageRoomHolder } from '../task/make-image-room-holder';
import { makeImageRoomReader } from '../task/make-image-room-reader';
import type { TaskMessageView } from '../task/render-task-message';
import type {
  ConversationRun,
  GapReader,
  ImageTally,
  MessageTimeOptions,
  TurnNote,
} from '../types';
import type { TurnSilence } from '../utils/build-turn-silence';
import { buildTurnSilence } from '../utils/build-turn-silence';
import type { AssistantFrame } from '../utils/run-guest-turn';
import { runGuestTurn } from '../utils/run-guest-turn';
import { SessionInvalidatedError } from '../utils/session-invalidated-error';
import { pickWaitTelling } from './pick-wait-telling';
import type { OpeningBatch } from './read-opening-batch';
import { readOpeningBatch } from './read-opening-batch';
import { readTurnRecalledThrough } from './read-turn-recalled-through';
import { buildStepHold, buildTaskRun, runApprovedCalls } from './run-approved-calls';
import { writeLiveReply } from './write-live-reply';
import { writeReplyVoids } from './write-reply-voids';

export interface LiveTurnPlan {
  readonly resume: SessionPoint | null;
  readonly systemPrompt: string;

  readonly preamble: readonly string[];

  readonly signal: AbortSignal;

  readonly times: MessageTimeOptions;
  readonly view: TaskMessageView;

  readonly images: ImageTally;

  // the skills the session's context has seen before the turn
  readonly skillsSeen: readonly SkillSighting[];

  // the session the turn runs on, which the turn's step token hands each tool call
  readonly session: ToolSession;

  // the wait notices in the inbox that an earlier turn's opening told
  readonly toldWaitNotices: ReadonlySet<number>;

  // where the content of the events that a new session's opening replays came from
  readonly openingSources: readonly RuleSource[];
}

interface LiveWrites {
  // the sequences of the replies written so far, in order
  readonly written: number[];

  // the reasoning summaries sent since the last reply
  readonly summaries: string[];
}

export async function runLiveTurn(
  run: ConversationRun,
  stepInput: StepInput,
  plan: LiveTurnPlan,
): Promise<CompletedTurn> {
  const input = await runApprovedCalls(run, stepInput, plan);

  const gaps = input.taskID === conversationTaskID ? makeGapReader(run.context) : undefined;

  const opening = await readOpeningBatch(run.context, input.inbox, {
    ...plan,
    ...(gaps === undefined ? {} : { gaps }),
    imageBudget: run.imageBudget,
    ...(run.inStepActions === undefined ? {} : { replies: run.inStepActions.replies }),
  });

  const silence = buildTurnSilence(opening.batch.records);
  const taskRun = buildTaskRun(input);

  // grows as the turn reads more: its events block, and each message that lands while it runs
  const sources = collectRecordSources(opening.batch.records);

  takeSources(sources, plan.openingSources);

  // each attempt starts from what the last committed turn saw, the boundary its session resumes at
  const skillSightings = makeSkillSightings(plan.skillsSeen);

  const stepToken = run.endpoint.startStep(
    buildStepRunID(input),
    {
      ...plan.session,
      skillSightings,
      reserveImages: makeImageReserver(opening.images),
      readImageRoom: makeImageRoomReader(opening.images),
      ...makeImageRoomHolder(opening.images),
      endSilently: silence.end,
      policy: buildStepPolicyFrame(run.frame, opening.batch.records, sources),
      step: buildStepHold(run, input, plan.signal),
    },
    taskRun,
  );

  const live: LiveWrites = { written: [], summaries: [] };

  try {
    return await runTokenTurn(run, input, {
      ...plan,
      token: stepToken.token,
      opening,
      silence,
      live,
      sources,
      skillSightings,
      ...(gaps === undefined ? {} : { gaps }),
    });
  } catch (error) {
    // A turn that a cleanup aborted keeps its replies: the user read them, and its rerun skips the
    // messages they answer.
    if (!(plan.signal.reason instanceof SessionInvalidatedError)) {
      await voidFailedAttempt(run, input, live.written, error);
    }

    throw error;
  } finally {
    await stepToken.stop();
  }
}

interface TokenTurnPlan extends LiveTurnPlan {
  readonly token: string;
  readonly opening: OpeningBatch;
  readonly silence: TurnSilence;
  readonly live: LiveWrites;

  // the sources that the step's policy frame holds
  readonly sources: RuleSource[];
  readonly skillSightings: SkillSightings;
  readonly gaps?: GapReader;
}

// A turn that throws keeps none of the replies it wrote. A runner that lost its lease writes
// nothing, and the next step's sweep voids what it left. A failed void write leaves the sweep the
// same work, and must not hide the error that failed the turn.
export async function voidFailedAttempt(
  run: Pick<ConversationRun, 'context' | 'log'>,
  input: StepInput,
  sequences: readonly number[],
  cause: unknown,
): Promise<void> {
  if (cause instanceof LeaseLostError || sequences.length === 0) {
    return;
  }

  try {
    await writeReplyVoids(run, input, [
      { sequences, runID: buildStepRunID(input), reason: 'attempt_failed' },
    ]);
  } catch (error) {
    run.log(
      'reply_void.failed',
      { error: error instanceof Error ? error.message : 'unknown' },
      'warn',
    );
  }
}

async function runTokenTurn(
  run: ConversationRun,
  input: StepInput,
  plan: TokenTurnPlan,
): Promise<CompletedTurn> {
  plan.signal.throwIfAborted();

  const [url, note] = await Promise.all([
    readToolURL(run, plan.signal),
    readTurnNote(run, plan.resume === null),
  ]);

  takeSources(plan.sources, note?.sources ?? []);

  const opening = plan.opening;

  const sent = new Set(opening.batch.records.map((record) => record.sequence));
  const silent = new Set(opening.batch.silent.map((record) => record.sequence));

  const held = renderHeldMessages(opening.batch.records, plan.times, plan.view);
  const waits = pickWaitTelling(input.inbox, sent, plan.toldWaitNotices);

  const turnInput = buildTurnInput(opening.batch.messages, [
    ...plan.preamble,
    note?.text ?? null,
    renderToldWaitNotices(waits, plan.times),
    held,
  ]);

  const live = new AbortController();

  const hasMore = input.inbox.length > opening.batch.records.length;

  try {
    const capabilities = run.harness.capabilities;

    const turn = await runGuestTurn({
      harness: run.harness,
      sandbox: run.sandbox,
      command: run.command,
      turn: {
        type: 'turn',
        profile: run.turnProfile,
        tools: { url, token: plan.token },
        ...(run.harness.session === null ? {} : { resume: plan.resume }),
        systemPrompt: plan.systemPrompt,
        limits: {
          modelCalls: capabilities.has('turn-limit') ? (run.modelCallLimit ?? null) : null,
          toolCallWaitMs: run.harness.toolCallWaitMs,
        },
        input: turnInput,
      },
      messages:
        hasMore || !capabilities.has('live-messages')
          ? []
          : readLiveInbox(run.context, {
              taskID: input.taskID,
              canCut: capabilities.has('live-cut'),
              sent,
              silent,
              signal: live.signal,
              times: plan.times,
              view: plan.view,
              images: opening.images,
              silence: plan.silence,
              sources: plan.sources,
              ...(plan.gaps === undefined ? {} : { gaps: plan.gaps }),
              log: run.log,
            }),
      signal: plan.signal,
      ...(capabilities.has('interrupt') ? { interrupt: input.interrupt } : {}),
      readRecallMark: () => readTurnRecalledThrough(run.context, input),
      readSkillsSeen: plan.skillSightings.list,
      ...(run.onModelCall === undefined ? {} : { onCall: run.onModelCall }),
      onAssistant: (frame, read) =>
        writeAssistantReply(run, input, plan.live, { frame, read, sent }),
    });

    return {
      turn,
      sent,
      silent,
      hasMore: hasMore || opening.images.isCapped,
      notedThrough: note?.throughSequence ?? null,
      waitTelling: buildWaitTelling(waits, turnInput),
      images: opening.images.spent,
      skillsSeen: turn.skillsSeen ?? plan.skillsSeen,
      isSilent: plan.silence.isSilent(),
      runID: buildStepRunID(input),
    };
  } finally {
    live.abort();
  }
}

async function readToolURL(run: ConversationRun, signal: AbortSignal): Promise<string> {
  const route = await run.sandbox.toolRoute();

  signal.throwIfAborted();

  invariant(route, 'the conversation sandbox has no tool route');

  return route.url;
}

function readTurnNote(run: ConversationRun, isNewSession: boolean): Promise<TurnNote | null> {
  return run.readTurnNote === undefined
    ? Promise.resolve(null)
    : run.readTurnNote({ isNewSession });
}

// The SDK acknowledges an inbox record by its message's uuid, so the preamble joins the first
// message rather than going in a message of its own. A turn with no message, such as a started
// task's first, sends the preamble alone under a uuid that names no inbox record.
function buildTurnInput(
  messages: readonly InboxMessage[],
  blocks: readonly (string | null)[],
): readonly InboxMessage[] {
  const [first, ...rest] = messages;
  const preamble = blocks.filter((block) => block !== null);

  if (first === undefined && preamble.length > 0) {
    return [{ uuid: crypto.randomUUID(), text: preamble.join('\n\n') }];
  }

  if (first === undefined || preamble.length === 0) {
    return messages;
  }

  return [{ ...first, text: [...preamble, first.text].join('\n\n') }, ...rest];
}

interface AssistantReply {
  readonly frame: AssistantFrame;

  // the uuids the guest has reported read so far
  readonly read: readonly string[];

  // the sequences of the inbox records the turn has sent
  readonly sent: ReadonlySet<number>;
}

async function writeAssistantReply(
  run: ConversationRun,
  input: StepInput,
  live: LiveWrites,
  assistant: AssistantReply,
): Promise<number | null> {
  if (assistant.frame.summary !== undefined) {
    live.summaries.push(assistant.frame.summary);
  }

  if (assistant.frame.text === '') {
    return null;
  }

  const sequence = await writeLiveReply(run, input, {
    messageID: assistant.frame.messageID,
    text: assistant.frame.text,
    summary: live.summaries.splice(0).join('\n\n'),
    runID: buildStepRunID(input),
    readSequences: collectReadSequences(assistant),
  });

  live.written.push(sequence);

  return sequence;
}

function collectReadSequences(assistant: AssistantReply): readonly number[] {
  return assistant.read
    .map((uuid) => decodeInboxUUID(uuid))
    .filter((read): read is number => read !== null && assistant.sent.has(read));
}

// The opening rides on the first message, so the notices count as told only once the model reads
// that message.
function buildWaitTelling(
  told: readonly LogRecord[],
  turnInput: readonly InboxMessage[],
): WaitTelling | null {
  const [carrier] = turnInput;

  return told.length === 0 || carrier === undefined
    ? null
    : { sequences: told.map((record) => record.sequence), carrierUUID: carrier.uuid };
}
