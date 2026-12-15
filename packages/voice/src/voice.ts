import { feature, operation } from '@heynixie/core';
import type { Execute } from '@heynixie/core';
import { z } from 'zod';
import type { Call, CallReport, Line, Speech } from './types.ts';

const hangUpInput = z.object({}).strict();
const hangUpOutput = z.object({ call: z.string(), ended: z.boolean() });
const ringInput = z.object({ to: z.string().min(3) });
const ringOutput = z.object({ call: z.string() });

// A distribution gives each call the actor `{ id: call.id, role: 'call' }`, and hangUp reads it.
export function voice(speech: Speech) {
  const lines = new Map<string, Line>();

  const hangUp = operation({
    help: 'End the call you are on',
    example: {},
    input: hangUpInput,
    output: hangUpOutput,
    run: async (_, ctx) => {
      const line = ctx.actor.role === 'call' ? lines.get(ctx.actor.id) : undefined;

      if (line === undefined) {
        throw new Error('hangUp needs a caller on a live call');
      }

      return { call: line.id, ended: await speech.hangUp(line.id, 'assistant') };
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
    try {
      await onCall({
        id: line.id,
        from: line.from,
        talk: (execute, stop) => talk(line, execute, stop),
      });
    } catch {
      // the distribution records its own failure; the line still has to end
    } finally {
      if (line.ended() === undefined) {
        await speech.hangUp(line.id, 'stopped');
      }

      lines.delete(line.id);
    }
  };

  const listen = (onCall: (call: Call) => Promise<unknown>, signal: AbortSignal) => {
    signal.throwIfAborted();

    return speech.answer((line) => {
      lines.set(line.id, line);
      void runCall(line, onCall);
    });
  };

  return Object.assign(
    feature('voice', 'Hang up the current call or ring a number', { hangUp, ring }),
    {
      listen,
    },
  );
}

async function talk(line: Line, execute: Execute, signal: AbortSignal): Promise<CallReport> {
  const runs: CallReport['runs'] = [];

  let code = await line.next();

  while (code !== undefined && !signal.aborted) {
    const run = await execute({ code }, signal);

    runs.push(run);
    line.say(run.kind);

    code = await line.next();
  }

  return { call: line.id, runs, end: line.ended() ?? 'stopped' };
}
