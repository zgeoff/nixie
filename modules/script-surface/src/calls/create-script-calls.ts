import { UnwordableError, actOnce, fillListing, resolveUserEdits } from '@heynixie/agent';
import type { ModelWords } from '@heynixie/agent';
import type { ActionResult, Clock, SubjectRef, WriteTx } from '@heynixie/kernel';
import type { JsonValue, Want } from '@heynixie/script-replay';
import type { Message, OverLimit, Step, TriggerListing } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import {
  CALLS_AT_ONCE,
  HELP_FUNCTION,
  SCRIPT_KINDS,
  SCRIPT_SUBJECT_TYPE,
  SHOW_FUNCTION,
} from '../constants.ts';
import type { PickedFunctions } from '../functions/pick-functions.ts';
import { renderHelp } from '../help/render-help.ts';
import type { HeardCall, ScriptsScope } from '../types.ts';
import { formatUserEdits } from './format-user-edits.ts';
import { readPictureAnswer } from './read-picture-answer.ts';
import { toAnswer } from './to-answer.ts';
import type { CallAnswer } from './to-answer.ts';
import { toJSONValue } from './to-json-value.ts';

export interface CallsParts {
  readonly step: Step<ScriptsScope>;
  readonly words: ModelWords;
  readonly ownerName: string;
  readonly functions: PickedFunctions;
  readonly triggers: readonly TriggerListing[];

  // Fixed at the script's first step.
  readonly zone: string;
  readonly starterID: string;
  readonly clock: Pick<Clock, 'sleep'>;

  // Aborts as the user interrupts the turn that waits for the script, so nothing more may start.
  readonly stopping: AbortSignal;
}

// How long an answer that came waits for the others that are out, so that a script which reads many
// things at once is replayed once for them all. A replay costs about 70 ms.
const GATHER_MS = 200;

// waits: every call that is out waits for an answer from outside, and the messages were read before
// the last look at them.
type CallsRound =
  | { readonly kind: 'stopping' }
  | { readonly kind: 'heard'; readonly heard: readonly HeardCall[] }
  | {
      readonly kind: 'waits';
      readonly messages: readonly Message[];
      readonly isForUser: boolean;
    };

export interface ScriptCalls {
  // Makes the calls that the script wants, and returns once it has something new to hear, which is
  // stored by then.
  readonly run: (wants: readonly Want[], heard: readonly HeardCall[]) => Promise<CallsRound>;
}

type Became = ActionResult | OverLimit;

interface Landed {
  readonly want: Want;

  // Null for help and show, which are no actions.
  readonly result: Became | null;
}

type CallInput =
  | { readonly kind: 'own' }
  | { readonly kind: 'act'; readonly input: unknown }
  | Extract<ActionResult, { readonly kind: 'invalid' }>;

// The calls of one step of a script. Each acts under its own place, so it acts once however often the
// step runs.
export function createScriptCalls(parts: CallsParts): ScriptCalls {
  const step = parts.step;

  const waiting = new Map<string, { readonly want: Want; readonly kind: string }>();
  const flying = new Set<string>();

  const landed: Landed[] = [];

  const state: { hasLooked: boolean; failure: { readonly error: unknown } | null } = {
    hasLooked: false,
    failure: null,
  };

  let changed = Promise.withResolvers<void>();
  let drained = Promise.withResolvers<void>();

  // The calls that go out together have their inputs read in one transaction.
  const startCalls = (wants: readonly Want[]): void => {
    if (wants.length === 0) {
      return;
    }

    const inputs = step.commit((tx) => resolveInputs(tx, parts, wants));

    for (const [index, want] of wants.entries()) {
      void startCall(want, inputs, index);
    }
  };

  const startCall = async (
    want: Want,
    inputs: Promise<readonly CallInput[]>,
    index: number,
  ): Promise<void> => {
    const key = formatKey(want);

    flying.add(key);

    try {
      const read = await inputs;

      if (parts.stopping.aborted) {
        return;
      }

      const input = read[index];

      invariant(input !== undefined, 'each call has its input');

      const result = await actCall(parts, want, input);

      // One that the interrupt called off never happened.
      if (result?.kind !== 'stopped') {
        landed.push({ want, result });
      }
    } catch (error) {
      state.failure ??= { error };
    } finally {
      flying.delete(key);
      changed.resolve();

      if (flying.size === 0) {
        drained.resolve();
      }
    }
  };

  // Waits for the first answer, then a moment for the rest.
  const gather = async (): Promise<void> => {
    const over = new AbortController();

    if (landed.length === 0) {
      await changed.promise;
    }

    if (flying.size > 0) {
      await Promise.race([drained.promise, parts.clock.sleep(GATHER_MS, over.signal)]);

      over.abort();
    }
  };

  const look = async (wants: readonly Want[]): Promise<readonly Landed[]> => {
    const found = await Promise.all(
      wants.map(async (want) => ({
        want,
        result: isOwn(want) ? null : await step.findAction(formatKey(want), want.operation),
      })),
    );

    return found.filter((one) => one.result !== null);
  };

  // Keeps what landed, in order, and returns what the script hears of it.
  const keep = (
    batch: readonly Landed[],
    heard: readonly HeardCall[],
  ): Promise<readonly HeardCall[]> => {
    const settled = batch.filter((one) => !isOpen(one.result));

    for (const one of batch) {
      if (isOpen(one.result)) {
        waiting.set(formatKey(one.want), { want: one.want, kind: one.result?.kind ?? '' });
      } else {
        waiting.delete(formatKey(one.want));
      }
    }

    return settled.length === 0
      ? Promise.resolve([])
      : step.commit((tx) => writeHeardCalls(tx, parts, settled, heard));
  };

  const readWaiting = async (heard: readonly HeardCall[]): Promise<CallsRound> => {
    const messages = await step.unread();
    const found = await look([...waiting.values()].map((one) => one.want));
    const kept = await keep(found, heard);

    return kept.length > 0
      ? { kind: 'heard', heard: kept }
      : {
          kind: 'waits',
          messages,
          isForUser: [...waiting.values()].some((one) => one.kind === 'asked'),
        };
  };

  return {
    run: async (wants, heard) => {
      let queue = wants.filter(
        (want) =>
          !waiting.has(formatKey(want)) &&
          !flying.has(formatKey(want)) &&
          !landed.some((one) => formatKey(one.want) === formatKey(want)),
      );

      // What an earlier step began is found before anything acts for the first time.
      if (!state.hasLooked) {
        state.hasLooked = true;

        const found = await look(queue);

        const begun = new Set(found.map((one) => formatKey(one.want)));

        landed.push(...found);

        queue = queue.filter((want) => !begun.has(formatKey(want)));
      }

      while (true) {
        if (parts.stopping.aborted) {
          return { kind: 'stopping' };
        }

        const free = Math.max(0, CALLS_AT_ONCE - flying.size - waiting.size - landed.length);

        startCalls(queue.splice(0, free));

        if (flying.size > 0) {
          await gather();
        }

        changed = Promise.withResolvers<void>();
        drained = Promise.withResolvers<void>();

        if (state.failure !== null) {
          throw state.failure.error;
        }

        const batch = landed.splice(0);

        const kept = await keep(batch, heard);

        if (kept.length > 0) {
          return { kind: 'heard', heard: kept };
        }

        if (batch.length === 0 && flying.size === 0 && landed.length === 0) {
          return parts.stopping.aborted ? { kind: 'stopping' } : readWaiting(heard);
        }
      }
    },
  };
}

async function resolveInputs(
  tx: WriteTx<ScriptsScope>,
  parts: CallsParts,
  wants: readonly Want[],
): Promise<readonly CallInput[]> {
  const inputs: CallInput[] = [];

  for (const want of wants) {
    const input = await resolveCallInput(tx, parts, want);

    inputs.push(input);
  }

  return inputs;
}

// An operation that has gone gets the input as it is, and the act then says that it has gone.
async function resolveCallInput(
  tx: WriteTx<ScriptsScope>,
  parts: CallsParts,
  want: Want,
): Promise<CallInput> {
  if (isOwn(want)) {
    return { kind: 'own' };
  }

  const listing = findListing(parts, want.operation);

  if (listing === null) {
    return { kind: 'act', input: want.input };
  }

  const translated = await parts.words.resolveInput(listing.input, want.input, {
    zone: parts.zone,
    wired: tx.wired,
  });

  return translated.kind === 'translated'
    ? { kind: 'act', input: translated.value }
    : { kind: 'invalid', issues: translated.issues };
}

function isOwn(want: Want): boolean {
  return want.operation === HELP_FUNCTION || want.operation === SHOW_FUNCTION;
}

function findListing(parts: CallsParts, operation: string) {
  const listing = [...parts.functions.functions.values()].find(
    (one) => one.operation === operation,
  );

  return listing === undefined ? null : fillListing(listing, parts.triggers);
}

function formatKey(want: Want): string {
  return `${want.operation}#${String(want.count)}`;
}

function actCall(parts: CallsParts, want: Want, input: CallInput): Promise<Became | null> {
  const acting: Parameters<typeof actOnce>[0] = {
    findAction: parts.step.findAction,
    act: (key, operation, given) =>
      parts.step.act(key, operation, given, { signal: parts.stopping }),
  };

  return match(input)
    .returnType<Promise<Became | null>>()
    .with({ kind: 'own' }, () => Promise.resolve(null))
    .with({ kind: 'act' }, (read) => actOnce(acting, formatKey(want), want.operation, read.input))
    .with({ kind: 'invalid' }, (invalid) => Promise.resolve(invalid))
    .exhaustive();
}

function isOpen(result: Became | null): boolean {
  return result?.kind === 'asked' || result?.kind === 'sending';
}

const jsonObject = z.record(z.string(), z.json());

async function writeHeardCalls(
  tx: WriteTx<ScriptsScope>,
  parts: CallsParts,
  settled: readonly Landed[],
  heard: readonly HeardCall[],
): Promise<readonly HeardCall[]> {
  const kept: HeardCall[] = [];

  for (const one of settled) {
    const want = one.want;
    const result = one.result;
    const pictures = [...heard, ...kept].filter((call) => call.picture !== undefined).length;

    const call = await (result === null
      ? resolveOwnCall(tx, parts, want, pictures)
      : resolveCall(tx, parts, want, result));

    await tx.append({
      kind: SCRIPT_KINDS.heard,
      subject: { type: SCRIPT_SUBJECT_TYPE, id: parts.step.thread.id },
      references:
        call.actionID === null
          ? []
          : [{ role: 'quotes', target: { type: 'kernel.action', id: call.actionID } }],
      clear: {
        place: heard.length + kept.length + 1,
        operation: call.operation,
        count: call.count,
        kind: call.kind,
        actionID: call.actionID,
        sources: call.sources.map((source) => ({ type: source.type, id: source.id })),
        isPrivate: call.isPrivate,
      },
      copies: [],
      payload: jsonObject.parse({
        answer: call.answer,
        ...(call.changed === undefined ? {} : { changed: call.changed }),
        ...(call.picture === undefined ? {} : { picture: call.picture }),
      }),
    });

    kept.push(call);
  }

  return kept;
}

const helpInput = z.object({ area: z.string().exactOptional() });

async function resolveOwnCall(
  tx: WriteTx<ScriptsScope>,
  parts: CallsParts,
  want: Want,
  count: number,
): Promise<HeardCall> {
  const place = { operation: want.operation, count: want.count };
  const traces = { actionID: null, sources: [], isPrivate: false };

  if (want.operation === HELP_FUNCTION) {
    const area = helpInput.safeParse(want.input).data?.area ?? null;
    const value = renderHelp(parts.functions, area, parts);

    return { ...place, ...traces, kind: 'done', answer: { ok: true, value } };
  }

  const shown = await readPictureAnswer(parts.words, tx.wired, {
    input: want.input,
    threadID: parts.starterID,
    count,
  });

  return { ...place, ...traces, ...shown };
}

async function resolveCall(
  tx: WriteTx<ScriptsScope>,
  parts: CallsParts,
  want: Want,
  result: Became,
): Promise<HeardCall> {
  const answer = await resolveAnswer(tx, parts, want.operation, result);

  const edits =
    result.kind === 'over-limit'
      ? []
      : await resolveUserEdits(
          parts.words,
          findListing(parts, want.operation)?.input ?? {},
          result,
          { threadID: null, zone: parts.zone, wired: tx.wired, times: 'exact' },
        );

  const changed = formatUserEdits(edits, parts.ownerName);

  return {
    operation: want.operation,
    count: want.count,
    ...answer,
    ...(changed === null ? {} : { changed }),
    actionID: 'actionID' in result ? result.actionID : null,
    sources: collectSources(result),
    isPrivate: 'isPrivate' in result && result.isPrivate,
  };
}

const UNSHOWN: CallAnswer = {
  kind: 'failed',
  answer: {
    ok: false,
    kind: 'failed',
    reason: 'the call ran, and nixie could not show its result. Do not repeat it to see it',
  },
};

async function resolveAnswer(
  tx: WriteTx<ScriptsScope>,
  parts: CallsParts,
  operation: string,
  result: Became,
): Promise<CallAnswer> {
  try {
    const shown = await resolveShown(tx, parts, operation, result);

    const listing = findListing(parts, operation);

    // A program wrote its input by the names that help gave it.
    const named =
      result.kind === 'invalid' && listing !== null
        ? { ...result, issues: parts.words.buildIssues(listing.input, result.issues) }
        : result;

    return toAnswer(named, shown, parts.ownerName) ?? UNSHOWN;
  } catch (error) {
    if (error instanceof UnwordableError) {
      return UNSHOWN;
    }

    throw error;
  }
}

// The value or the refusal as the program reads it, with short IDs and exact times. An operation that
// has gone since gives its value as nixie keeps it.
function resolveShown(
  tx: WriteTx<ScriptsScope>,
  parts: CallsParts,
  operation: string,
  result: Became,
): Promise<JsonValue> {
  const listing = findListing(parts, operation);

  const word = async (schema: unknown, value: unknown): Promise<JsonValue> => {
    const shown = await parts.words.resolveOutput(schema, value, {
      threadID: null,
      zone: parts.zone,
      wired: tx.wired,
      times: 'exact',
    });

    return toJSONValue(shown.value);
  };

  return match(result)
    .returnType<Promise<JsonValue>>()
    .with({ kind: 'done' }, (done) => word(listing?.output ?? {}, done.value))
    .with({ kind: 'refused' }, (refused) => word(listing?.refusal ?? {}, refused.refusal))
    .with({ kind: 'sent', outcome: { kind: 'done' } }, (sent) =>
      Promise.resolve(toJSONValue(sent.outcome.sent)),
    )
    .otherwise(() => Promise.resolve(null));
}

function collectSources(result: Became): readonly SubjectRef[] {
  return 'sources' in result ? (result.sources ?? []) : [];
}
