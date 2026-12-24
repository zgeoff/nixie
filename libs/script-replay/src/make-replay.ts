import type { Clock } from '@zgeoff/std';
import { JSException, QuickJS } from 'quickjs-wasi';
import type { JSValueHandle } from 'quickjs-wasi';
import { z } from 'zod';
import { MEMORY_LIMIT_BYTES, REPLAY_LIMIT_MS, RESULT_LIMIT_CHARACTERS } from './constants.ts';
import { isNestedTooDeep } from './is-nested-too-deep.ts';
import { PRELUDE } from './prelude.ts';
import { toFunctionPath } from './to-function-path.ts';
import type { CallPlace, End, Heard, Next, Replay, Script, Want } from './types.ts';

// Runs a script from its start with what it heard before, in the same order, and says what it wants
// next. The same script and answers always give the same. The clock has to be steady, as it measures how
// long a replay runs. A replay blocks its process, so an abort only keeps one from starting.
export function makeReplay(engine: WebAssembly.Module, clock: Pick<Clock, 'now'>): Replay {
  return (script, heard, signal) => {
    signal.throwIfAborted();

    return runReplay({ engine, clock }, script, heard);
  };
}

interface ReplayParts {
  readonly engine: WebAssembly.Module;
  readonly clock: Pick<Clock, 'now'>;
}

async function runReplay(
  parts: ReplayParts,
  script: Script,
  heard: readonly Heard[],
): Promise<Next> {
  const source = buildSource(script.code);

  if (source.kind === 'threw') {
    return { kind: 'ended', end: source };
  }

  const untilMs = parts.clock.now() + REPLAY_LIMIT_MS;
  const late = { is: false };

  try {
    using vm = await QuickJS.create({
      wasm: parts.engine,
      memoryLimit: MEMORY_LIMIT_BYTES,
      interruptHandler: () => {
        late.is ||= parts.clock.now() > untilMs;

        return late.is;
      },
      timezoneOffset: (timeSecs: number) => readOffsetMinutes(timeSecs * 1000, script.zone),
      wasi: (memory: WebAssembly.Memory) => ({
        clock_time_get: (_clock: number, _precision: bigint, at: number) => {
          new DataView(memory.buffer).setBigUint64(
            at,
            BigInt(script.startedAtMs) * 1_000_000n,
            true,
          );

          return 0;
        },
      }),
    });

    return runHeard(vm, source.text, script, heard);
  } catch (error) {
    return pickFailure(error, late.is);
  }
}

type Source =
  | { readonly kind: 'source'; readonly text: string }
  | { readonly kind: 'threw'; readonly reason: string };

// Takes out types, for a model that writes them.
function buildSource(code: string): Source {
  try {
    const text = new Bun.Transpiler({ loader: 'ts', target: 'browser' }).transformSync(
      `globalThis.script = async (nixie) => {\n${code}\n};`,
    );

    return {
      kind: 'source',
      text: `(() => { ${text}\nconst { script } = globalThis; delete globalThis.script; return script; })()`,
    };
  } catch (error) {
    return { kind: 'threw', reason: `SyntaxError: ${renderSyntaxError(error)}` };
  }
}

const PARSE_POSITION = z.object({ line: z.number() });
const PARSE_ERROR = z.object({ message: z.string(), position: PARSE_POSITION.nullish() });
const PARSE_ERRORS = z.object({ errors: z.array(PARSE_ERROR) });

function renderSyntaxError(error: unknown): string {
  const many = PARSE_ERRORS.safeParse(error);
  const found = many.success ? many.data.errors[0] : PARSE_ERROR.safeParse(error).data;
  const line = found?.position?.line;

  // The script starts on the second line of what was parsed.
  return line === undefined
    ? (found?.message ?? String(error))
    : `${found?.message ?? ''} (line ${String(line - 1)})`;
}

const OFFSET = /GMT(?<sign>[+-])(?<hours>\d{2}):(?<minutes>\d{2})/u;

// Minutes west of UTC, as Date counts them.
function readOffsetMinutes(atMs: number, zone: string): number {
  const format = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' });

  const text = format.format(atMs);
  const groups = OFFSET.exec(text)?.groups;
  const minutes = Number(groups?.['hours'] ?? 0) * 60 + Number(groups?.['minutes'] ?? 0);

  return groups?.['sign'] === '-' ? minutes : -minutes;
}

class NestingError extends Error {
  override name = 'NestingError';
}

const WANTS = z.array(
  z.object({ operation: z.string(), count: z.int().positive(), input: z.json() }),
);

const END = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('returned'), value: z.json() }),
    z.object({ kind: z.literal('threw'), reason: z.string() }),
  ])
  .nullable();

function runHeard(vm: QuickJS, source: string, script: Script, heard: readonly Heard[]): Next {
  using prelude = vm.evalCode(PRELUDE);
  using plan = vm.newString(renderPlan(script));
  using host = vm.callFunction(prelude, vm.undefined, plan);

  const callHost = (name: string, ...args: readonly JSValueHandle[]): string => {
    using method = host.getProp(name);
    using given = vm.callFunction(method, vm.undefined, ...args);

    return given.toString();
  };

  using body = vm.evalCode(source);

  callHost('watch', body);

  vm.executePendingJobs();

  const asked = new Map<string, Want>();

  const readAsked = (): void => {
    const listed = parseGiven(callHost('takeAsked'));

    for (const want of WANTS.parse(listed)) {
      asked.set(toKey(want), want);
    }
  };

  readAsked();

  for (const one of heard) {
    const key = toKey(one);

    if (!asked.has(key)) {
      readAsked();
    }

    if (!asked.has(key)) {
      return { kind: 'changed-path', operation: one.operation, count: one.count };
    }

    using text = vm.newString(JSON.stringify(one));

    callHost('land', text);

    vm.executePendingJobs();
  }

  readAsked();

  const ended = callHost('end');

  if (ended.length > RESULT_LIMIT_CHARACTERS) {
    return { kind: 'limit', limit: 'result' };
  }

  const end: End | null = END.parse(parseGiven(ended));

  const landed = new Set(heard.map((one) => toKey(one)));

  const calls = [...asked].filter(([key]) => !landed.has(key)).map(([, want]) => want);

  if (calls.length > 0) {
    return { kind: 'wants', calls, end };
  }

  return end === null ? { kind: 'stuck' } : { kind: 'ended', end };
}

function renderPlan(script: Script): string {
  return JSON.stringify({
    seed: script.seed,
    functions: script.functions.map((operation) => ({ operation, ...toFunctionPath(operation) })),
  });
}

// What the script gave, checked for its depth before anything walks it.
function parseGiven(text: string): unknown {
  const given: unknown = JSON.parse(text);

  if (isNestedTooDeep(given)) {
    throw new NestingError();
  }

  return given;
}

function toKey(place: CallPlace): string {
  return `${place.operation}#${String(place.count)}`;
}

// A script that ran out of time or memory can't catch it, so it comes out here.
function pickFailure(error: unknown, isLate: boolean): Next {
  if (isLate) {
    return { kind: 'limit', limit: 'time' };
  }

  if (error instanceof NestingError) {
    return { kind: 'limit', limit: 'nesting' };
  }

  if (error instanceof JSException) {
    return error.message.includes('out of memory')
      ? { kind: 'limit', limit: 'memory' }
      : { kind: 'ended', end: { kind: 'threw', reason: `${error.name}: ${error.message}` } };
  }

  // Recursion with no end overflows the engine's stack, or the host's under it.
  if (error instanceof WebAssembly.RuntimeError || error instanceof RangeError) {
    return { kind: 'limit', limit: 'memory' };
  }

  throw error;
}
