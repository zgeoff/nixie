import type { ContractOutputs, WireActionResult } from '@heynixie/contract';
import invariant from 'tiny-invariant';
import type { ActOptions, Diverged, Presence, RequestSession } from '../types.ts';
import { buildOnceKey } from './build-once-key.ts';
import type { Turns } from './create-turns.ts';
import { isNewAndDone } from './is-new-and-done.ts';
import { pickNeededTap } from './pick-needed-tap.ts';
import { writeAction } from './write-action.ts';
import type { ActRequest, ActScope } from './write-action.ts';

interface TappedScope extends ActScope {
  readonly session: RequestSession;
  readonly turns: Turns;
}

interface TappedRequest extends ActRequest {
  readonly tap?:
    | {
        readonly evidence: unknown;
        readonly key?: { readonly keyID: string; readonly key: string } | undefined;
      }
    | undefined;
}

type ActAnswer = ContractOutputs['operations']['act'] | Diverged;

// Runs an act of a session, with the tap it brings or the window an earlier one opened. Two tries of
// one press go one after the other, so the second finds what the first became and uses no tap up.
export function writeTappedAction(
  scope: TappedScope,
  request: TappedRequest,
  signal: AbortSignal | undefined,
): Promise<ActAnswer> {
  if (request.clientActionID === undefined) {
    return runTappedAction(scope, request, signal, null);
  }

  const once = buildOnceKey(scope.session.sessionID, request.clientActionID);

  return scope.turns.run(once, async () => {
    const foundBefore = await scope.capability.findAction(request.operation, once);

    return runTappedAction(scope, request, signal, foundBefore);
  });
}

async function runTappedAction(
  scope: TappedScope,
  request: TappedRequest,
  signal: AbortSignal | undefined,
  foundBefore: object | null,
): Promise<ActAnswer> {
  // The kernel compares the input with the first try's, and answers what that became.
  if (foundBefore !== null) {
    return writeAction(scope, request, signal);
  }

  const tap = await readTap(scope, request);

  if (tap.kind !== 'read') {
    return tap;
  }

  const result = await tap.run((onStarted) =>
    writeAction(scope, request, signal, { presence: tap.presence, onStarted }),
  );

  if (result.kind === 'diverged' || result.kind === 'tap-refused') {
    return result;
  }

  await tap.settle(isNewAndDone({ operation: request.operation, foundBefore, result }));

  const level = pickNeededTap(request.operation, result);

  return level === null
    ? result
    : {
        kind: 'needs-tap',
        level,
        hasPasskey: await scope.ports.signedIn.taps.readHasPasskey(),
      };
}

type OnStarted = NonNullable<ActOptions['onStarted']>;

type Acted = Diverged | WireActionResult;

// Runs the act, with the key that the tap brought held for it.
type RunAct = (
  act: (onStarted: OnStarted | null) => Promise<Acted>,
) => Promise<Acted | Extract<ActAnswer, { kind: 'tap-refused' }>>;

type TapRead =
  | {
      readonly kind: 'read';
      readonly presence: Presence | null;
      readonly run: RunAct;
      readonly settle: (isNewAndDone: boolean) => Promise<void>;
    }
  | Extract<ActAnswer, { kind: 'invalid' | 'tap-refused' }>;

// A tap that fails refuses the act, also while a window is open.
async function readTap(scope: TappedScope, request: TappedRequest): Promise<TapRead> {
  const taps = scope.ports.signedIn.taps;
  const sessionID = scope.session.sessionID;

  if (request.tap === undefined) {
    const presence = await taps.readWindow(sessionID);

    return {
      kind: 'read',
      presence,
      run: (act) => act(null),
      settle: () => Promise.resolve(),
    };
  }

  const digest = scope.capability.digest(request.operation, request.input);

  if (digest.kind === 'invalid') {
    return digest;
  }

  const tap = await taps.verify({
    sessionID,
    purpose: { kind: 'act', operation: request.operation, inputDigest: digest.inputDigest },
    evidence: request.tap.evidence,
  });

  if (tap.kind === 'refused') {
    return { kind: 'tap-refused', why: tap.why };
  }

  // Nothing reads the key before the tap counts.
  const given = request.tap.key;

  return {
    kind: 'read',
    presence: tap.presence,
    run:
      given === undefined
        ? (act) => act(null)
        : makeRunWithKey(
            scope,
            { operation: request.operation, input: digest.input },
            { ...given, passkeyID: tap.passkeyID },
          ),
    settle: tap.settle,
  };
}

interface GivenKey {
  readonly keyID: string;
  readonly key: string;
  readonly passkeyID: string;
}

function makeRunWithKey(
  scope: TappedScope,
  request: Pick<TappedRequest, 'input' | 'operation'>,
  given: GivenKey,
): RunAct {
  return async (act) => {
    const tapKeys = scope.ports.tapKeys;

    const needs = await tapKeys?.readNeeds({
      operation: request.operation,
      input: request.input,
    });

    if (tapKeys === undefined || needs?.opens?.keyID !== given.keyID) {
      return { kind: 'tap-refused', why: 'wrong-key' };
    }

    const acted: { result: Acted | null } = { result: null };

    const held = await tapKeys.run(given, needs.for, async (noteAction) => {
      const result = await act(noteAction);

      acted.result = result;

      return (
        result.kind !== 'diverged' &&
        isNewAndDone({ operation: request.operation, foundBefore: null, result })
      );
    });

    if (held.kind === 'refused') {
      return { kind: 'tap-refused', why: 'wrong-key' };
    }

    invariant(acted.result !== null, 'a key that is held runs its act');

    return acted.result;
  };
}
