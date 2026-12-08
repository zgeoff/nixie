import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition, ToolOutcome } from '@heynixie/tools/definition';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { ringsPerHour } from '../ring/pick-ring-refusal';
import { ringCall } from '../ring/ring-call';
import type { CallsContext } from '../types';

export const ringToolName = 'call.ring';
const refusals = ['do_not_disturb', 'quiet_hours', 'call_running', 'no_device'] as const;

// The tool that rings the user for a call. The conversation and a started task granted it hold it,
// and a call never does. The outcome of the ring wakes the thread that rang.
export function buildRingTool(readCalls: () => CallsContext | undefined): ToolDefinition {
  return defineTool({
    name: ringToolName,
    description:
      "Rings {{ owner.name }}'s devices for a voice call with you, and returns the call's ID " +
      'while it rings, or why the ring was refused. Use it only when something needs ' +
      '{{ owner.name }} now and a message could reach them too late, such as a change to a ' +
      'plan they are about to act on. For anything that can wait, send a message instead, ' +
      'and send one when the ring is refused. When {{ owner.name }} answers, the call opens ' +
      'by saying your reason, and the call runs in its own thread. The end of the ring ' +
      'reaches you as a call notice: answered, declined, or missed when nobody answered. The ' +
      "ring waits for {{ owner.name }}'s review when a rule asks for one. You can ring at most " +
      `${String(ringsPerHour)} times an hour.`,
    input: z.strictObject({
      reason: z
        .string()
        .trim()
        .min(1)
        .max(500)
        .describe(
          'Why you ring, in 1 or 2 short sentences that the call says to ' +
            "{{ owner.name }} first, such as 'Your 3pm moved to 4pm and the venue changed.'",
        ),
    }),

    // either the call ID with ringing true, or the refusal alone
    output: z.strictObject({
      callID: z.string().exactOptional(),
      ringing: z.literal(true).exactOptional(),
      refused: z.enum(refusals).exactOptional(),
    }),
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: ['reason'],
      results: { callID: 'owner_data', ringing: 'owner_data', refused: 'owner_data' },
    },
    execution: 'direct',
    run: async (call, tool): Promise<ToolOutcome> => {
      const calls = readCalls();

      if (calls === undefined) {
        return { status: 'error', message: 'Calls are off. Send a message instead.' };
      }

      const rung = await ringCall(calls, { thread: tool.run.thread, reason: call.input.reason });

      return match(rung)
        .with({ kind: 'ringing' }, (ringing): ToolOutcome => ({
          status: 'ok',
          result: { callID: ringing.callID, ringing: true },
        }))
        .with({ kind: 'refused' }, (refused): ToolOutcome => ({
          status: 'ok',
          result: { refused: refused.refusal },
        }))
        .with({ kind: 'failed' }, (failed): ToolOutcome => ({
          status: 'error',
          message: failed.message,
        }))
        .exhaustive();
    },
  });
}
