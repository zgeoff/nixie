import { done, field, refuse } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { formatTiming } from '@heynixie/timers';
import { z } from 'zod';
import { findScheduleTimeIssue } from './find-schedule-time-issue.ts';
import { readScheduleResult } from './read-schedule-result.ts';
import {
  openingMessageField,
  scheduleRefusal,
  scheduledOutput,
  whenField,
} from './schedule-content.ts';
import { SCHEDULE_IMPACT } from './schedule-impact.ts';
import type { ScheduleOperation, SchedulePorts, ScheduleScope } from './types.ts';
import { writeScheduleSet } from './write-schedule-set.ts';

const inputSchema = z.strictObject({
  message: openingMessageField,
  when: whenField,
  agentID: z
    .string()
    .min(1)
    .describe('Who works in each thread. Omit it to continue as yourself.')
    .exactOptional(),
});

type Input = z.infer<typeof inputSchema>;

type OpeningTx = ReadTx<ScheduleScope> & { readonly action: ActionOrigin };

const UNKNOWN_AUTHOR = {
  kind: 'unknown-author',
  sentence: 'The caller has no active agent identity.',
} as const;

const UNAVAILABLE = {
  kind: 'unavailable',
  sentence: 'Choose an available agent for the scheduled thread.',
} as const;

export function buildScheduleThread(
  ports: SchedulePorts,
): ScheduleOperation<Input, z.infer<typeof scheduledOutput>, z.infer<typeof scheduleRefusal>> {
  const readOpening = async (tx: OpeningTx, input: Input) => {
    const identity = await ports.readAuthor(tx.wired, tx.action);

    if (identity === null) {
      return refuse(UNKNOWN_AUTHOR);
    }

    const agentID = await ports.resolveAgent(tx.wired, identity.author, input.agentID, tx.action);

    return agentID === null
      ? refuse(UNAVAILABLE)
      : ({
          kind: 'found',
          content: {
            ...identity,
            setBy: identity.author,
            agentID,
            message: input.message,
            when: input.when,
          },
        } as const);
  };

  return {
    description:
      'Schedules a fresh thread with this message at one time or on a repeat, and returns its ID, timing and up to its next three times. Include the facts the agent needs, because each opening starts a fresh thread.',
    toolName: 'threads_schedule',
    input:
      ports.agentSubjectType === undefined
        ? inputSchema
        : inputSchema.extend({
            agentID: field
              .id(ports.agentSubjectType)
              .exactOptional()
              .describe('Who works in each thread. Omit it to continue as yourself.'),
          }),
    content: ['message'],
    output: scheduledOutput,
    refusal: scheduleRefusal,
    describeRefusal: (refusal) => refusal.sentence,
    impact: async (input, tx) => {
      if (ports.agentSubjectType === undefined) {
        return SCHEDULE_IMPACT;
      }

      const opening = input.agentID === undefined ? await readOpening(tx, input) : null;
      const agentID = input.agentID ?? (opening?.kind === 'found' ? opening.content.agentID : null);

      return agentID === null
        ? SCHEDULE_IMPACT
        : { ...SCHEDULE_IMPACT, uses: [{ type: ports.agentSubjectType, id: agentID }] };
    },
    check: async (input, tx) => {
      const issue = findScheduleTimeIssue(input.when, {
        nowMs: tx.nowMs,
        ownerZone: await ports.readZone(tx.wired),
      });

      if (issue !== undefined) {
        return issue;
      }

      const opening = await readOpening(tx, input);

      return opening.kind === 'refused' ? opening : undefined;
    },
    describe: async (input, tx) => {
      const zone = await ports.readZone(tx.wired);

      // The kernel redraws from the submitted input without the caller, so an omitted target
      // shows both cases and the approval version covers the current default.
      const defaultAgentID =
        input.agentID === undefined
          ? await ports.resolveAgent(tx.wired, { kind: 'user' }, undefined)
          : null;

      const agent =
        input.agentID ??
        (defaultAgentID === null
          ? 'The requesting agent. You have no available default agent.'
          : `The requesting agent. Your requests use the default agent (${defaultAgentID}).`);

      return {
        sentence: 'Schedule a thread',
        ...(input.agentID === undefined ? { basis: JSON.stringify(defaultAgentID) } : {}),
        fields: [
          { label: 'Message', value: input.message, edit: { kind: 'text', path: ['message'] } },
          { label: 'When', value: formatTiming(input.when, zone) },
          { label: 'Agent', value: agent },
        ],
      };
    },
    expiresAtMs: (input) => ('at' in input.when ? input.when.at : null),
    apply: async (tx, input) => {
      const issue = findScheduleTimeIssue(input.when, {
        nowMs: tx.nowMs,
        ownerZone: await ports.readZone(tx.wired),
      });

      if (issue !== undefined) {
        return refuse({ kind: 'past', sentence: issue.message });
      }

      const opening = await readOpening(tx, input);

      if (opening.kind === 'refused') {
        return opening;
      }

      const scheduleID = await writeScheduleSet(tx, ports.timers, opening.content);
      const changed = await readScheduleResult(tx, ports, { scheduleID, when: input.when });

      return done(changed);
    },
  };
}
