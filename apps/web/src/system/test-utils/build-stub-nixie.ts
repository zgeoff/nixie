import type {
  ContractOutputs,
  OperationName,
  OutputOf,
  TapAnswer,
  WireActionResult,
} from '@heynixie/contract';
import { buildNixieClient } from '@heynixie/contract';
import type { LockAnswer } from '../lock/types.ts';
import type { NixieClient } from '../types.ts';
import { pickField } from '../utils/pick-field.ts';
import { buildStubDevice } from './build-stub-device.ts';
import { buildStubSockets } from './build-stub-sockets.ts';

interface StubCall {
  readonly operation: unknown;
  readonly input: unknown;

  // The name of the press, or left out of a read.
  readonly clientActionID?: unknown;

  // The passkey tap that the call came with, or left out when it brought none.
  readonly tap?: unknown;
}

export interface StubNixie {
  readonly nixie: NixieClient;

  // Every operation the page ran, in order.
  readonly calls: readonly StubCall[];

  // Answers the operation with this value from the next call on, as nixie does after a change.
  readonly updateValue: <Name extends OperationName>(name: Name, value: OutputOf<Name>) => void;

  // Answers each call of the operation from now on with the value built from its input.
  readonly updateValueByInput: <Name extends OperationName>(
    name: Name,
    buildValue: (input: unknown) => OutputOf<Name> | Promise<OutputOf<Name>>,
  ) => void;

  // The name of each file the page uploaded, in order. Each gets the ID file-1, file-2 and so on.
  readonly uploads: readonly string[];

  // The ID of each press the page asked about, in order. nixie answers what the press became, or
  // that none began.
  readonly finds: readonly unknown[];

  // Answers the operation with this whole result from the next call on.
  readonly updateResult: (name: OperationName, result: WireActionResult | TapAnswer) => void;

  // Answers a page that asks for a tap with this from the next call on.
  readonly updateAskedTap: (answer: ContractOutputs['session']['askTap']) => void;

  // What the page asked a tap for, in order.
  readonly askedTaps: readonly unknown[];

  // Ends the press under the ID with this result, as an approval or a forget does later.
  readonly settlePress: (clientActionID: string, result: WireActionResult) => void;

  // Signs the browser in anew. It starts on session-1.
  readonly updateSession: (sessionID: string, sessionKind?: string) => void;

  // Answers this lock from the next call on. It starts open, and never locks itself.
  readonly updateLock: (lock: Partial<LockAnswer>) => void;

  // Answers a page that finishes an outside sign-in with this from the next call on. It starts as
  // not-found.
  readonly updateFinishedSignIn: (answer: ContractOutputs['session']['finishSignIn']) => void;

  // Answers a page that begins to add a passkey with this from the next call on. It starts as begun.
  readonly updateBegunPasskey: (answer: ContractOutputs['session']['beginPasskey']) => void;

  // Answers a page that finishes adding a passkey with this from the next call on. It starts as
  // added.
  readonly updateAddedPasskey: (answer: ContractOutputs['session']['finishPasskey']) => void;

  // What the page began and finished adding passkeys with, in order.
  readonly passkeyAdds: {
    readonly begun: readonly unknown[];
    readonly finished: readonly unknown[];
  };

  // The text of each request that carried input, in order, but for an uploaded file.
  readonly bodies: readonly string[];

  // What the page came back from an outside sign-in with, for each time it asked, in order.
  readonly returns: readonly unknown[];

  // The lock number of each input the page sent, in order. nixie answers null to an older one.
  readonly inputs: readonly unknown[];

  // How often the page signed out.
  readonly signOuts: { readonly count: number };

  // How often the page asked which operations it may run. nixie answers none.
  readonly lists: { readonly count: number };

  // Each time the page said that it is on screen, with its feed and its thread.
  readonly shows: readonly unknown[];

  // Loses the next answer of the operation, once nixie has done it.
  readonly loseAnswer: (name: OperationName) => void;

  // Holds each answer of the operation until the test resolves the gate, or loses it, as an
  // unreachable nixie does, once the test rejects the gate.
  readonly hold: (
    name: OperationName | 'operations.find' | 'session.current' | 'session.finishSignIn',
  ) => PromiseWithResolvers<void>;

  // Answers the operation at once from the next call on, as before a hold.
  readonly release: (
    name: OperationName | 'operations.find' | 'session.current' | 'session.finishSignIn',
  ) => void;
}

// The real client on a stand-in for the browser's fetch, which answers each named operation as done
// with its value, or with the whole result given for it. An operation with neither ends as
// unreachable, as it does for an actor that may not reach it.
export function buildStubNixie(
  values: { readonly [Name in OperationName]?: OutputOf<Name> },
  results: Readonly<Partial<Record<OperationName, WireActionResult>>> = {},
): StubNixie {
  const calls: StubCall[] = [];

  const gates = new Map<unknown, Promise<void>>();

  const answers = new Map<unknown, unknown>([
    ...Object.entries(values).map(
      ([name, value]) => [name, { kind: 'done', actionID: 'action-stub', value }] as const,
    ),
    ...Object.entries(results),
  ]);

  const valueBuilders = new Map<unknown, (input: unknown) => unknown>();

  const uploads: string[] = [];
  const askedTaps: unknown[] = [];
  const tapAnswer: { current: unknown } = { current: null };
  const finds: unknown[] = [];
  const returns: unknown[] = [];
  const finished: { answer: unknown } = { answer: { kind: 'refused', reason: 'not-found' } };

  const passkeyAnswers: {
    begun: ContractOutputs['session']['beginPasskey'];
    added: ContractOutputs['session']['finishPasskey'];
  } = {
    begun: {
      kind: 'begun',
      options: {
        challenge: 'challenge-new',
        rp: { id: 'nixie.example', name: 'nixie' },
        user: { id: 'dXNlcg', name: 'nixie', displayName: 'nixie' },
        pubKeyCredParams: [{ alg: -7, type: 'public-key' }],
        timeout: 300_000,
        excludeCredentials: [],
        authenticatorSelection: {
          residentKey: 'required',
          requireResidentKey: true,
          userVerification: 'required',
        },
        attestation: 'none',
        extensions: { prf: {} },
      },
    },
    added: { kind: 'added', passkeyID: 'passkey-added', ended: [] },
  };

  const begunPasskeys: unknown[] = [];
  const finishedPasskeys: unknown[] = [];
  const bodies: string[] = [];

  const losing = new Set<unknown>();

  // what each press became, by its ID
  const became = new Map<unknown, unknown>();

  const signedIn = {
    sessionID: 'session-1',
    sessionKind: 'app',
    actor: { id: 'actor-you', label: 'You' },
  };

  const state: { lock: LockAnswer } = {
    lock: { isLocked: false, lockNumber: 0, afterMinutes: null, locksAtMs: null, nowMs: 0 },
  };

  const inputs: unknown[] = [];
  const signOuts = { count: 0 };
  const lists = { count: 0 };
  const shows: unknown[] = [];

  const client = buildNixieClient({
    baseURL: 'http://127.0.0.1',
    fetch: async (url, init) => {
      if (new URL(url).pathname === '/rpc/files/') {
        await gates.get('files.upload');

        uploads.push(new URL(url).searchParams.get('name') ?? '');

        return Response.json({ file: `file-${String(uploads.length)}` });
      }

      if (new URL(url).pathname.endsWith('/session/current')) {
        await gates.get('session.current');

        return Response.json({ json: { ...signedIn, lock: state.lock } });
      }

      if (new URL(url).pathname.endsWith('/session/signOut')) {
        signOuts.count += 1;

        return Response.json({ json: { ended: [] } });
      }

      if (new URL(url).pathname.endsWith('/operations/list')) {
        lists.count += 1;

        return Response.json({ json: { operations: [] } });
      }

      const text = await new Response(init.body).text();

      bodies.push(text);

      const sent: unknown = JSON.parse(text);
      const body = pickField(sent, 'json');
      const operation = pickField(body, 'operation');
      const clientActionID = pickField(body, 'clientActionID');

      if (new URL(url).pathname.endsWith('/operations/find')) {
        finds.push(clientActionID);

        const found = became.get(clientActionID) ?? null;

        await gates.get('operations.find');

        return Response.json({ json: found });
      }

      if (new URL(url).pathname.endsWith('/live/show')) {
        shows.push(body);

        return Response.json({ json: {} });
      }

      if (new URL(url).pathname.endsWith('/session/finishSignIn')) {
        returns.push(body);

        await gates.get('session.finishSignIn');

        return Response.json({ json: finished.answer });
      }

      if (new URL(url).pathname.endsWith('/session/beginPasskey')) {
        begunPasskeys.push(body);

        return Response.json({ json: passkeyAnswers.begun });
      }

      if (new URL(url).pathname.endsWith('/session/finishPasskey')) {
        finishedPasskeys.push(body);

        return Response.json({ json: passkeyAnswers.added });
      }

      if (new URL(url).pathname.endsWith('/session/askTap')) {
        askedTaps.push(pickField(body, 'purpose'));

        const options = {
          challenge: `challenge-${String(askedTaps.length)}`,
          rpId: 'nixie.example',
          timeout: 300_000,
          allowCredentials: [],
          userVerification: 'required',
        };

        return Response.json({
          json: tapAnswer.current ?? { kind: 'asked', options, passkeys: [] },
        });
      }

      if (new URL(url).pathname.endsWith('/session/recordInput')) {
        const lockNumber = pickField(body, 'lockNumber');

        inputs.push(lockNumber);

        const isCurrent = lockNumber === state.lock.lockNumber;

        return Response.json({ json: isCurrent ? { locksAtMs: state.lock.locksAtMs } : null });
      }

      // it takes any passkey, for the lock as it stands
      if (new URL(url).pathname.endsWith('/session/unlock')) {
        if (pickField(body, 'lockNumber') !== state.lock.lockNumber) {
          return Response.json({ json: { kind: 'refused', why: 'newer-lock', lock: state.lock } });
        }

        state.lock = { ...state.lock, isLocked: false, lockNumber: state.lock.lockNumber + 1 };

        return Response.json({ json: { kind: 'open', lock: state.lock } });
      }

      const tap = pickField(body, 'tap');

      calls.push({
        operation,
        input: pickField(body, 'input'),
        ...(clientActionID === undefined ? {} : { clientActionID }),
        ...(tap === undefined ? {} : { tap }),
      });

      await gates.get(operation);

      const buildValue = valueBuilders.get(operation);

      const answer =
        buildValue === undefined
          ? answers.get(operation)
          : {
              kind: 'done',
              actionID: 'action-stub',
              value: await buildValue(pickField(body, 'input')),
            };

      const result = became.get(clientActionID) ?? answer ?? { kind: 'unreachable', operation };
      const kind = pickField(result, 'kind');

      if (clientActionID !== undefined && kind !== 'needs-tap' && kind !== 'tap-refused') {
        became.set(clientActionID, result);
      }

      if (losing.delete(operation)) {
        throw new TypeError('Failed to fetch');
      }

      return Response.json({ json: result });
    },
  });

  return {
    nixie: {
      client,
      now: () => 1_800_000_000_000,
      page: {
        subscribeToSuspension: () => () => {},
        isShown: () => true,
        subscribe: () => () => {},
      },
      startTimer: () => () => {},
      startLastingTimer: () => () => {},
      sessionSignal: new AbortController().signal,
      openSocket: buildStubSockets().openSocket,
      storage: buildStubDevice().buildTab(),
      passkeys: {
        prompts: {
          tap: () => Promise.resolve({ kind: 'cancelled' }),
          makePasskey: () => Promise.resolve({ kind: 'cancelled' }),
        },
        request: () => Promise.resolve('left'),
      },
    },
    calls,
    uploads,
    finds,
    askedTaps,
    returns,
    passkeyAdds: { begun: begunPasskeys, finished: finishedPasskeys },
    bodies,
    updateBegunPasskey: (answer) => {
      passkeyAnswers.begun = answer;
    },
    updateAddedPasskey: (answer) => {
      passkeyAnswers.added = answer;
    },
    updateFinishedSignIn: (answer) => {
      finished.answer = answer;
    },
    loseAnswer: (name) => {
      losing.add(name);
    },
    settlePress: (clientActionID, result) => {
      became.set(clientActionID, result);
    },
    updateSession: (sessionID, sessionKind = 'app') => {
      signedIn.sessionID = sessionID;
      signedIn.sessionKind = sessionKind;
    },
    updateLock: (lock) => {
      state.lock = { ...state.lock, ...lock };
    },
    inputs,
    signOuts,
    lists,
    shows,
    updateAskedTap: (answer) => {
      tapAnswer.current = answer;
    },
    updateResult: (name, result) => {
      valueBuilders.delete(name);
      answers.set(name, result);
    },
    hold: (name) => {
      const gate = Promise.withResolvers<void>();

      gates.set(name, gate.promise);

      return gate;
    },
    release: (name) => {
      gates.delete(name);
    },
    updateValue: (name, value) => {
      valueBuilders.delete(name);
      answers.set(name, { kind: 'done', actionID: 'action-stub', value });
    },
    updateValueByInput: (name, buildValue) => {
      valueBuilders.set(name, buildValue);
    },
  };
}
