import type { EvaluateOptions, ProgramBridge } from '@heynixie/core';
import { parse } from 'acorn';
import { collectProblems } from './collect-problems.ts';
import { ProgramError } from './program-error.ts';
import { runProgram } from './run-program.ts';
import { toData, toHostValue } from './to-data.ts';

// Runs a model-written function body against the bridge, and nothing else. The program reaches
// the host only through bridge.call. It holds only plain-data copies and cannot loop, define a
// function or catch an error, so it ends after at most one pass over its syntax.
export async function evaluate(
  code: string,
  bridge: ProgramBridge,
  options: EvaluateOptions,
): Promise<unknown> {
  const signal = options.signal;
  const limits = options.limits;

  signal.throwIfAborted();

  const deadlineMs = performance.now() + limits.timeoutMs;

  const codeBytes = new TextEncoder().encode(code).byteLength;

  if (codeBytes > limits.maxCodeBytes) {
    throw new ProgramError(
      'limit',
      `program is ${codeBytes} bytes; the limit is ${limits.maxCodeBytes}`,
    );
  }

  const program = parseProgram(code);
  const problems = collectProblems(program);

  if (problems.length > 0) {
    throw new ProgramError(
      'refused',
      `program refused before running:\n- ${problems.slice(0, 5).join('\n- ')}`,
    );
  }

  const stop = createStop(signal, limits.timeoutMs, deadlineMs);
  let steps = 0;

  try {
    const value = await stop.race(
      runProgram(program, {
        async callAPI(path, input) {
          stop.check();

          steps += 1;

          if (steps > limits.maxSteps) {
            throw new ProgramError('limit', `program made more than ${limits.maxSteps} api calls`);
          }

          const hostInput = toHostValue(input, `the input to ${path}`);

          stop.check();

          const result = await stop.race(bridge.call(path, hostInput));

          stop.check();

          return toData(result, `the result of ${path}`);
        },
      }),
    );

    stop.check();

    const result = toHostValue(value, 'the program result');

    stop.check();

    const resultBytes =
      result === undefined ? 0 : new TextEncoder().encode(JSON.stringify(result)).byteLength;

    if (resultBytes > limits.maxResultBytes) {
      throw new ProgramError(
        'limit',
        `program returned ${resultBytes} bytes; the limit is ${limits.maxResultBytes}`,
      );
    }

    return result;
  } finally {
    stop.dispose();
  }
}

function parseProgram(code: string) {
  try {
    return parse(code, {
      ecmaVersion: 2024,
      sourceType: 'script',
      allowReturnOutsideFunction: true,
      allowAwaitOutsideFunction: true,
    });
  } catch (error) {
    throw new ProgramError(
      'refused',
      `program does not parse: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

interface Stop {
  race: <T>(work: Promise<T>) => Promise<T>;
  check: () => void;
  dispose: () => void;
}

// Ends the program at the time limit or when the caller aborts, even if a bridge call never
// settles. The pending call is abandoned; the host cancels its own handler through its signal.
// The clock check catches a deadline passed while the timer could not fire.
function createStop(signal: AbortSignal, timeoutMs: number, deadlineMs: number): Stop {
  let reason: ProgramError | undefined;
  const deferred = Promise.withResolvers<never>();
  const stopped = deferred.promise;

  // Marks the rejection as handled, so a stop that no call is racing raises no unhandled rejection.
  // oxlint-disable-next-line promise/prefer-await-to-then -- awaiting would wait for the stop
  stopped.catch(() => {});

  const fire = (error: ProgramError) => {
    reason ??= error;

    deferred.reject(reason);
  };

  const late = () => new ProgramError('limit', `program ran past the ${timeoutMs} ms time limit`);

  const timer = setTimeout(
    () => {
      fire(late());
    },
    Math.max(0, deadlineMs - performance.now()),
  );

  const onAbort = () => {
    fire(new ProgramError('limit', 'program was cancelled'));
  };

  signal.addEventListener('abort', onAbort, { once: true });

  return {
    race: (work) => Promise.race([work, stopped]),
    check() {
      if (!reason && performance.now() > deadlineMs) {
        fire(late());
      }

      if (reason) {
        throw reason;
      }
    },
    dispose() {
      clearTimeout(timer);

      signal.removeEventListener('abort', onAbort);
    },
  };
}
