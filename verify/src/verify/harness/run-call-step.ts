import type { ContractClient } from '@heynixie/contract';
import type { ScriptedModelRequest, ScriptedReply } from '@heynixie/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { isConversationTurn } from './build-scripted-replies';
import type { callStepSchema } from './control-routes';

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
  readonly readRecords: () => Promise<readonly { kind: string; sequence: number }[]>;
  readonly startCall: () => Promise<unknown>;
  readonly emitSpeech: (
    event:
      | { kind: 'heard'; text: string; startedAtMs: number; endedAtMs: number }
      | { kind: 'spoke'; text: string; heardChars: number }
      | {
          kind: 'requests';
          responseID: string;
          requests: { id: string; name: string; arguments: string }[];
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
}

export async function runCallStep(
  deps: CallStepDependencies,
  state: CallState,
  step: z.output<typeof callStepSchema>,
): Promise<CallStepResult> {
  if (step === 'start') {
    await startCall(deps, state);
  } else if (step === 'prepare') {
    queueConversationReplies(deps);
  } else if (step === 'speak') {
    await deps.emitSpeech({
      kind: 'heard',
      text: 'What follows Tuesday?',
      startedAtMs: 0,
      endedAtMs: 900,
    });

    await deps.emitSpeech({ kind: 'spoke', text: 'Wednesday.', heardChars: 10 });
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

async function propose(deps: CallStepDependencies): Promise<void> {
  const past = await deps.readRecords();

  const before = past.at(-1)?.sequence ?? 0;

  // the user's words and the speech layer's own reach the call screen as captions
  await deps.emitSpeech({
    kind: 'heard',
    text: 'Remember my bees',
    startedAtMs: 0,
    endedAtMs: 1200,
  });

  await deps.emitSpeech({ kind: 'spoke', text: 'Sure, one moment.', heardChars: 17 });

  const deadline = performance.now() + waitLimitMs;

  for (;;) {
    const entries = await deps.readRecords();

    const heard = entries.find(
      (entry) => entry.kind === 'owner_message' && entry.sequence > before,
    );

    if (heard) {
      await runSpeechTool(deps, 'memory.remember', {
        text: 'The user keeps bees on the allotment.',
        gist: 'keeps bees',
        topic: 'allotment',
        eventIDs: [String(heard.sequence)],
      });

      return;
    }

    invariant(performance.now() < deadline, 'the call has no caller message');

    await Bun.sleep(pollMs);
  }
}

async function runSpeechTool(
  deps: CallStepDependencies,
  name: string,
  input: object,
): Promise<string> {
  const past = await readSpeech(deps);

  const before = past.filter((call) => call.method === 'results').length;
  const id = crypto.randomUUID();

  await deps.emitSpeech({
    kind: 'requests',
    responseID: id,
    requests: [{ id, name, arguments: JSON.stringify(input) }],
  });

  const deadline = performance.now() + waitLimitMs;

  for (;;) {
    const calls = await readSpeech(deps);

    const result = calls.filter((call) => call.method === 'results')[before];

    if (result) {
      return result.text ?? '';
    }

    invariant(performance.now() < deadline, 'the speech provider got no tool result');

    await Bun.sleep(pollMs);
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
  const text = await runSpeechTool(deps, 'device.list', {});

  const schema = z.object({ shortID: z.string(), onCall: z.boolean().optional() });
  const listed = z.object({ devices: z.array(schema) }).parse(JSON.parse(text));
  const device = listed.devices.find((item) => item.onCall === true);

  invariant(device, 'a browser must be on the call');

  await runSpeechTool(deps, 'device.show', {
    device: device.shortID,
    content: { kind: 'markdown', text: planText },
    minutes: 60,
  });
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

  deps.model.addReplies({ text: 'The call is over.', when: (body) => !isConversationTurn(body) });

  await deps.client.calls.hangUp({ callID, clientActionID: crypto.randomUUID() });
}

async function readCallID(deps: CallStepDependencies, state: CallState): Promise<string> {
  if (state.callID !== null) {
    return state.callID;
  }

  const read = await deps.readStartedCallID();

  return z.string().parse(read);
}
