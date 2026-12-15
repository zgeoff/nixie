import { feature, operation } from '@heynixie/core';
import type { Execute } from '@heynixie/core';
import { z } from 'zod';
import type { Call, CallListener, CallReport, Line, Speech } from './types.ts';

const hangUpInput = z.object({}).strict();
const hangUpOutput = z.object({ call: z.string(), ended: z.boolean() });
const ringInput = z.object({ to: z.string().min(3) });
const ringOutput = z.object({ call: z.string() });

interface LiveCall {
  line: Line;

  // aborts every run on the call once it hangs up, so no later step reaches the assistant
  hungUp: AbortController;
}

// A distribution gives each call the actor `{ id: call.id, role: 'call' }`, and hangUp reads it.
export function voice(speech: Speech) {
  const live = new Map<string, LiveCall>();

  const failures: unknown[] = [];

  const hangUp = operation({
    help: 'End the call you are on',
    example: {},
    input: hangUpInput,
    output: hangUpOutput,
    run: async (_, ctx) => {
      const current = ctx.actor.role === 'call' ? live.get(ctx.actor.id) : undefined;

      if (current === undefined) {
        throw new Error('hangUp needs a caller on a live call');
      }

      const ended = await speech.hangUp(current.line.id, 'assistant');

      current.hungUp.abort();

      return { call: current.line.id, ended };
    },
  });

  const ring = operation({
    help: 'Ring a phone number',
    example: { to: '+15550100' },
    input: ringInput,
    output: ringOutput,
    run: async (input) => ({ call: await speech.dial(input.to) }),
  });

  const runCall = async (line: Line, onCall: (call: Call) => Promise<unknown>) => {
    const current: LiveCall = { line, hungUp: new AbortController() };

    live.set(line.id, current);

    try {
      await onCall({
        id: line.id,
        talk: (execute, stop) => talk(current, execute, stop),
      });
    } catch (error) {
      failures.push(error);
    }

    try {
      if (line.ended() === undefined) {
        await speech.hangUp(line.id, 'stopped');
      }
    } catch (error) {
      failures.push(error);
    } finally {
      live.delete(line.id);
    }
  };

  // closing the listener waits for each call to finish, its hang-up included, then reports every
  // call failure, so the host's stop report carries them and speech closes only after
  const listen = (onCall: (call: Call) => Promise<unknown>, signal: AbortSignal): CallListener => {
    signal.throwIfAborted();

    const running = new Set<Promise<void>>();

    const answering = speech.answer((line) => {
      const call = runCall(line, onCall);

      running.add(call);
      void forgetWhenDone(running, call);
    });

    return {
      close: async () => {
        answering.close();

        await Promise.allSettled(running);

        if (failures.length > 0) {
          throw new AggregateError(failures.splice(0), 'voice calls failed');
        }
      },
    };
  };

  return Object.assign(feature('voice', 'Phone calls', { hangUp, ring }), { listen });
}

async function talk(current: LiveCall, execute: Execute, stop: AbortSignal): Promise<CallReport> {
  const runs: CallReport['runs'] = [];
  const signal = AbortSignal.any([stop, current.hungUp.signal]);

  let code = await readNext(current.line, signal);

  while (code !== undefined && !signal.aborted) {
    const run = await execute({ code }, signal);

    runs.push(run);
    current.line.say(run.kind);

    code = await readNext(current.line, signal);
  }

  return { call: current.line.id, runs, end: current.line.ended() ?? 'stopped' };
}

// a speech provider may wait on the caller forever, so a stop must not wait for it
async function readNext(line: Line, signal: AbortSignal): Promise<string | undefined> {
  if (signal.aborted) {
    return undefined;
  }

  const aborted = Promise.withResolvers<undefined>();

  const onAbort = () => {
    aborted.resolve(undefined);
  };

  signal.addEventListener('abort', onAbort, { once: true });

  try {
    return await Promise.race([line.next(), aborted.promise]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

async function forgetWhenDone(running: Set<Promise<void>>, call: Promise<void>): Promise<void> {
  await call;

  running.delete(call);
}
