import type { ContractClient } from '@heynixie/contract';
import type { ScriptedModelRequest, ScriptedReply } from '@heynixie/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { isConversationTurn } from './build-scripted-replies';
import type { callStepSchema } from './control-routes';
import { getOnCallDeviceID } from './get-on-call-device-id';

export interface CallStepResult {
  readonly callID: string | null;
  readonly speech: { method: string; text: string | null }[];
}

export interface CallStepDependencies {
  readonly client: ContractClient;
  readonly model: {
    readonly addReplies: (...replies: ScriptedReply[]) => void;
    readonly requests: readonly ScriptedModelRequest[];
  };
  readonly advanceClock: (durationMs: number) => Promise<unknown>;
  readonly startCall: () => Promise<unknown>;
  readonly emitSpeech: (
    event:
      | { kind: 'heard'; text: string; startedAtMs: number; endedAtMs: number }
      | { kind: 'spoke'; text: string; heardChars: number }
      | { kind: 'hand_off'; handOffID: string; request: string }
      | {
          kind: 'answer_played';
          handOffID: string;
          firstAudioMs: number;
          isCutOffByLayer: boolean;
          isInterruptedByYou: boolean;
        },
  ) => Promise<unknown>;
  readonly readSpeechCalls: () => Promise<unknown>;

  readonly readStartedCallID: () => Promise<unknown>;

  // stores a browser's subscription on the test build's own push service
  readonly subscribePush: () => Promise<unknown>;

  // each push that the test build's push service took, oldest first
  readonly readPushes: () => Promise<unknown>;
}

export interface CallState {
  callID: string | null;
  gate: PromiseWithResolvers<void> | null;
}

// Plays the user and the speech provider of one call on the fake speech layer: the call starts, one
// question is handed off with its model reply held, the reply is released, and the call hangs up.
export async function runCallStep(
  deps: CallStepDependencies,
  state: CallState,
  step: z.output<typeof callStepSchema>,
): Promise<CallStepResult> {
  if (step === 'start') {
    await startCall(deps, state);
  } else if (step === 'prepare') {
    queueConversationReplies(deps);
  } else if (step === 'hand-off') {
    await handOff(deps, state);
  } else if (step === 'hold') {
    // past the 1.5 s default of hold_after_ms, and short of a lease's lifetime
    await deps.advanceClock(2000);

    await waitForSpeech(deps, 'say');
  } else if (step === 'release') {
    state.gate?.resolve();

    await waitForSpeech(deps, 'answer');

    // the speech layer plays the answer through, which times the turn
    await deps.emitSpeech({
      kind: 'answer_played',
      handOffID: 'ask-1',
      firstAudioMs: 600,
      isCutOffByLayer: false,
      isInterruptedByYou: false,
    });
  } else if (step === 'propose') {
    await propose(deps);
  } else if (step === 'show') {
    await showOnDevice(deps);
  } else if (step === 'ring') {
    await ring(deps, state);
  } else if (step === 'hang-up') {
    await hangUp(deps, state);
  }

  const speech = await readSpeech(deps);

  return { callID: state.callID, speech };
}

async function startCall(deps: CallStepDependencies, state: CallState): Promise<void> {
  const before = deps.model.requests.length;

  queueConversationReplies(deps);

  const callID = await deps.startCall();

  state.callID = String(callID);

  await waitFor(() => deps.model.requests.length > before);
}

// the conversation wakes on the call's records, each time with one turn of its own; a reply left
// over from an earlier step never answers the turn that rings
function queueConversationReplies(deps: CallStepDependencies): void {
  deps.model.addReplies(...Array.from({ length: 6 }, () => ({ text: 'Noted.', when: isWakeTurn })));
}

function isWakeTurn(body: NonNullable<ScriptedModelRequest['body']>): boolean {
  return isConversationTurn(body) && !isRingTurn(body);
}

const ringRequest = 'Ring me when the parcel is out for delivery.';

// The turn that rings reads the request to ring, then the result of call.ring.
function isRingTurn(body: NonNullable<ScriptedModelRequest['body']>): boolean {
  const last = JSON.stringify(body.messages?.at(-1) ?? null);

  return isConversationTurn(body) && (last.includes(ringRequest) || last.includes('ringing'));
}

const pollMs = 50;
const waitLimitMs = 8000;

async function waitFor(isDone: () => boolean): Promise<void> {
  const deadline = performance.now() + waitLimitMs;

  while (!isDone()) {
    invariant(performance.now() < deadline, 'the model got no request');

    await Bun.sleep(pollMs);
  }
}

async function handOff(deps: CallStepDependencies, state: CallState): Promise<void> {
  state.gate = Promise.withResolvers<void>();

  deps.model.addReplies({
    text: 'You have two things today.',
    gate: state.gate.promise,
    when: isCallTurn,
  });

  await deps.emitSpeech({ kind: 'spoke', text: 'Hello, this is nixie.', heardChars: 21 });

  await deps.emitSpeech({
    kind: 'hand_off',
    handOffID: 'ask-1',
    request: 'What is on today?',
  });
}

type ScriptedModelBody = NonNullable<ScriptedModelRequest['body']>;

// Only a request with tools and no task start tool belongs to a call's turn, because the SDK also
// asks the model for small jobs with no tools.
function isCallTurn(body: ScriptedModelBody): boolean {
  return (body.tools?.length ?? 0) > 0 && !isConversationTurn(body);
}

async function waitForSpeech(deps: CallStepDependencies, method: string): Promise<void> {
  const deadline = performance.now() + waitLimitMs;

  let calls = await readSpeech(deps);

  while (!calls.some((call) => call.method === method)) {
    invariant(performance.now() < deadline, `the speech layer got no ${method}`);

    await Bun.sleep(pollMs);

    calls = await readSpeech(deps);
  }
}

const speechCallSchema = z.array(
  z.object({ method: z.string(), text: z.string().optional() }).loose(),
);

async function readSpeech(deps: CallStepDependencies): Promise<CallStepResult['speech']> {
  const read = await deps.readSpeechCalls();

  const calls = speechCallSchema.parse(read);

  return calls.map((call) => ({ method: call.method, text: call.text ?? null }));
}

// The call that the browser started holds the first speech session since the start. Its turn
// proposes a memory item that holds no quote of the user's words, so the item waits for approval,
// and the step waits for the turn's answer.
async function propose(deps: CallStepDependencies): Promise<void> {
  deps.model.addReplies(
    {
      toolUse: {
        name: 'mcp__nixie__memory_remember',
        input: {
          text: 'The user keeps bees on the allotment.',
          gist: 'keeps bees',
          topic: 'allotment',
        },
      },
      when: isCallTurn,
    },
    { text: 'I will ask you before I remember that.', when: isCallTurn },
  );

  // the user's words and the speech layer's own reach the call screen as captions
  await deps.emitSpeech({
    kind: 'heard',
    text: 'Remember my bees',
    startedAtMs: 0,
    endedAtMs: 1200,
  });

  await deps.emitSpeech({ kind: 'spoke', text: 'Sure, one moment.', heardChars: 17 });
  await deps.emitSpeech({ kind: 'hand_off', handOffID: 'ask-2', request: 'Remember my bees' });

  await waitForSpeech(deps, 'answer');
}

const planText = [
  '# This week',
  '',
  '- Monday: dentist at 9, then the allotment',
  '- Tuesday: write up the bee inspection',
  '- Wednesday: pick up the parcel from the depot',
  '- Thursday: lunch with Sam, then the library',
  '- Friday: tidy the shed',
].join('\n');

async function showOnDevice(deps: CallStepDependencies): Promise<void> {
  deps.model.addReplies(
    { toolUse: { name: 'mcp__nixie__device_list', input: {} }, when: isCallTurn },
    {
      toolUse: {
        name: 'mcp__nixie__device_show',
        input: (body: ScriptedModelBody) => ({
          device: getOnCallDeviceID(body),
          content: { kind: 'markdown', text: planText },
          minutes: 60,
        }),
      },
      when: isCallTurn,
    },
    { text: "I've put that on your screen.", when: isCallTurn },
  );

  await deps.emitSpeech({ kind: 'hand_off', handOffID: 'ask-3', request: 'What are my plans?' });

  await waitForSpeech(deps, 'answer');
}

// A browser subscribes, and the conversation's turn rings through call.ring. The step returns once
// the push service has the ring's one push, which holds the fixed sentence and the answer screen's
// link, and never the reason.
async function ring(deps: CallStepDependencies, state: CallState): Promise<void> {
  await deps.subscribePush();

  deps.model.addReplies(
    {
      toolUse: {
        name: 'mcp__nixie__call_ring',
        input: { reason: 'The parcel is out for delivery and needs a signature.' },
      },
      when: isRingTurn,
    },
    { text: 'I am ringing you now.', when: isRingTurn },
  );

  queueConversationReplies(deps);

  await deps.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    images: [],
    spans: [],
    text: ringRequest,
    thread: 'conversation',
  });

  const pushes = await waitForPushes(deps);

  const [push] = pushes;

  invariant(
    pushes.length === 1 && push?.sentence === 'ring',
    `the ring sent ${JSON.stringify(pushes)}`,
  );

  const link = new URL(push.link);

  invariant(link.pathname === '/call', `the ring links to ${push.link}`);

  state.callID = link.searchParams.get('ring');
}

const pushesSchema = z.array(
  z.strictObject({ sentence: z.string(), link: z.string(), payload: z.unknown() }),
);

async function waitForPushes(deps: CallStepDependencies): Promise<z.output<typeof pushesSchema>> {
  const deadline = performance.now() + waitLimitMs;

  for (;;) {
    const read = await deps.readPushes();

    const pushes = pushesSchema.parse(read);

    if (pushes.length > 0) {
      return pushes;
    }

    invariant(performance.now() < deadline, 'the ring sent no push');

    await Bun.sleep(pollMs);
  }
}

async function hangUp(deps: CallStepDependencies, state: CallState): Promise<void> {
  const callID = await readCallID(deps, state);

  deps.model.addReplies({ text: 'The call is over.', when: isCallTurn });

  await deps.client.calls.hangUp({ callID, clientActionID: crypto.randomUUID() });
}

async function readCallID(deps: CallStepDependencies, state: CallState): Promise<string> {
  if (state.callID !== null) {
    return state.callID;
  }

  const read = await deps.readStartedCallID();

  return z.string().parse(read);
}
