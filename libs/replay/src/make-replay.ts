import { JSException, QuickJS } from 'quickjs-wasi';
import type { JSValueHandle } from 'quickjs-wasi';
import { z } from 'zod';
import { MEMORY_LIMIT_BYTES, REPLAY_LIMIT_MS, RESULT_LIMIT_CHARACTERS } from './constants.ts';
import { PRELUDE } from './prelude.ts';
import type { Answered, Next, Replay, Script, ScriptEnd, Want } from './types.ts';

// Runs the script from its start, gives it the answers it had before in the order it heard them, and
// says what it wants next. It keeps nothing, so the same script and history always give the same. The
// engine is quickjs-wasi's, compiled.
export function makeReplay(engine: WebAssembly.Module): Replay {
  return (script, history) => runReplay(engine, script, history);
}

async function runReplay(
  engine: WebAssembly.Module,
  script: Script,
  history: readonly Answered[],
): Promise<Next> {
  const source = buildSource(script.code);

  if (source.kind === 'threw') {
    return { kind: 'wants', wants: [], end: source };
  }

  const untilMs = performance.now() + REPLAY_LIMIT_MS;
  const late = { is: false };

  try {
    using vm = await QuickJS.create({
      wasm: engine,
      memoryLimit: MEMORY_LIMIT_BYTES,
      interruptHandler: () => {
        late.is ||= performance.now() > untilMs;

        return late.is;
      },
      timezoneOffset: (timeSecs: number) => readOffsetMinutes(timeSecs * 1000, script.zone),
      wasi: (memory: WebAssembly.Memory) => ({
        clock_time_get: (_clock: number, _precision: bigint, at: number) => {
          new DataView(memory.buffer).setBigUint64(at, BigInt(script.atMs) * 1_000_000n, true);

          return 0;
        },
      }),
    });

    return runHistory(vm, source.text, script, history);
  } catch (error) {
    return pickFailure(error, late.is);
  }
}

type Source =
  | { readonly kind: 'source'; readonly text: string }
  | { readonly kind: 'threw'; readonly message: string };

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
    return { kind: 'threw', message: `SyntaxError: ${renderSyntaxError(error)}` };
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

const WANTS = z.array(z.object({ operation: z.string(), count: z.number(), input: z.string() }));

const END = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('returned'), value: z.json() }),
    z.object({ kind: z.literal('threw'), message: z.string() }),
  ])
  .nullable();

function runHistory(
  vm: QuickJS,
  source: string,
  script: Script,
  history: readonly Answered[],
): Next {
  using prelude = vm.evalCode(PRELUDE);
  using plan = vm.newString(JSON.stringify({ operations: script.operations }));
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
    const listed: unknown = JSON.parse(callHost('takeAsked'));

    for (const want of WANTS.parse(listed)) {
      asked.set(toKey(want), want);
    }
  };

  readAsked();

  for (const answered of history) {
    const key = toKey(answered);

    if (!asked.has(key)) {
      readAsked();
    }

    if (asked.get(key)?.input !== answered.input) {
      return { kind: 'changed-path', operation: answered.operation, count: answered.count };
    }

    using text = vm.newString(JSON.stringify(answered));

    callHost('land', text);

    vm.executePendingJobs();
  }

  readAsked();

  const ended = callHost('end');

  if (ended.length > RESULT_LIMIT_CHARACTERS) {
    return { kind: 'limit', limit: 'result' };
  }

  const end: ScriptEnd | null = END.parse(JSON.parse(ended));

  const landed = new Set(history.map((answered) => toKey(answered)));

  const wants = [...asked].filter(([key]) => !landed.has(key)).map(([, want]) => want);

  return end === null && wants.length === 0 ? { kind: 'stuck' } : { kind: 'wants', wants, end };
}

function toKey(want: Pick<Want, 'operation' | 'count'>): string {
  return `${want.operation}#${String(want.count)}`;
}

// A script that ran out of time or memory can't catch it, so it comes out here.
function pickFailure(error: unknown, isLate: boolean): Next {
  if (isLate) {
    return { kind: 'limit', limit: 'time' };
  }

  if (error instanceof JSException) {
    return error.message.includes('out of memory')
      ? { kind: 'limit', limit: 'memory' }
      : {
          kind: 'wants',
          wants: [],
          end: { kind: 'threw', message: `${error.name}: ${error.message}` },
        };
  }

  // Recursion with no end overflows the engine's stack, or the host's under it.
  if (error instanceof WebAssembly.RuntimeError || error instanceof RangeError) {
    return { kind: 'limit', limit: 'memory' };
  }

  throw error;
}
