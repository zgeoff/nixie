import type { JSONObject } from '@heynixie/log/records';
import { parseJSONObject } from '@heynixie/log/records';
import { defineResolvedTool } from '@heynixie/tools/definition';
import type { InputResolution, ToolDefinition } from '@heynixie/tools/definition';
import { collectHeldToolNames } from '@heynixie/tools/names';
import { addRelatedMemory, relatedMemoryOutput } from '@heynixie/tools/related';
import { buildOffsetAt, checkSchedule } from '@heynixie/triggers/schedule';
import type { ScheduleFacts } from '@heynixie/triggers/schedule';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { taskMinGapMinutes } from '../../task/constants';
import { formatUnknownTool } from '../build-define-version';
import { readDefinitionNotices } from '../read-definition-notices';
import { requestDefinitionChange } from '../request-definition-change';
import { buildConnectionPins } from './build-connection-pins';
import type { UsableConnections } from './build-connection-pins';
import type { ChatToolOptions } from './chat-tool-options';
import { notReadyMessage } from './chat-tool-options';
import { pickSavedPins } from './pick-saved-pins';
import { resolvedTaskDefineInputSchema, taskDefineInputSchema } from './task-define-input-schema';

// Held by the conversation alone: the tool stays out of every task's list.
export function buildTaskDefineTool(options: ChatToolOptions): ToolDefinition {
  const startNow =
    options.remindersEnabled === false
      ? 'For work to start now, use task.start. '
      : 'For work to start now, use task.start, and for a note to {{ owner.name }} at a time, use reminder.set. ';

  return defineResolvedTool({
    name: 'task.define',
    description:
      'Creates or replaces a task definition, which runs a task from its brief on a ' +
      'repeating schedule or at one time, and returns its ID, its trigger in words and its ' +
      'next fire. Use it for work that recurs, such as a weekly summary, or for a task that ' +
      `writes self-notes. ${startNow}` +
      'Once it applies, {{ owner.name }} sees a notice with an undo. When the ' +
      "task's tools would ask at each run, nixie also opens a card that lets it run without asking, and " +
      'ruleProposal names it, so tell {{ owner.name }} to answer it before the first run. A replace keeps ' +
      'only the fields you pass, so pass every field you want kept. Fires must be at least ' +
      '5 minutes apart. A refusal comes back as refused, with a code and what to change. ' +
      'related lists memory close to the definition, and the call applies either way.',
    input: taskDefineInputSchema,
    runInput: resolvedTaskDefineInputSchema,
    output: z.strictObject({
      definitionID: z.string().exactOptional(),
      rendered: z.string().exactOptional().describe('the trigger in words'),
      next: z.string().nullable().exactOptional().describe('the date of the next fire'),
      changeID: z.string().exactOptional().describe('the ID of the change'),
      ruleProposal: z
        .string()
        .exactOptional()
        .describe('the ID of the rule change card that lets the task run without asking'),
      refused: z
        .looseObject({})
        .exactOptional()
        .describe('the code of the refusal and its payload'),
      related: relatedMemoryOutput.exactOptional(),
    }),
    declaration: {
      effects: ['schedule'],
      destinations: [],
      amount: null,
      content: [],
      results: {
        definitionID: 'owner_data',
        rendered: 'owner_data',
        next: 'owner_data',
        changeID: 'owner_data',
        ruleProposal: 'owner_data',
        refused: 'owner_data',
        related: 'untrusted',
      },
    },
    execution: 'direct',
    definesJob: true,
    resolveInput: (input) => resolveDefineConnections(options, input),
    prepare: (input) => {
      const context = options.readDefinitions();

      return context === null
        ? Promise.resolve({ status: 'error' as const, message: notReadyMessage })
        : Promise.resolve(prepareDefine(input, context.toolNames));
    },
    run: async (call, toolContext) => {
      const input = call.input;
      const given = input;
      const context = options.readDefinitions();

      if (context === null) {
        return { status: 'error', message: notReadyMessage };
      }

      const { definitionID, trigger: givenTrigger, connections: named, ...rest } = given;

      const ownerZone = await options.readZone('owner');

      const checked = checkDefineTrigger(givenTrigger, {
        nowMs: context.log.writer.clock.now(),
        ownerZone,
        minGapMinutes: taskMinGapMinutes,
      });

      if (checked.status === 'refused') {
        return {
          status: 'ok',
          result: { refused: checked.refused },
          refusalCode: checked.refused.code,
        };
      }

      const trigger = checked.trigger;

      const usable = await options.connections?.readUsable();

      const pinned = pickSavedPins({ tools: rest.tools, connections: named, usable: usable ?? {} });

      if (pinned.status === 'unresolved') {
        const refused = {
          code: 'connections_unresolved',
          path: 'connections',
          sentence:
            'The connections of this call were not resolved before its approval. Call again.',
        };

        return { status: 'ok', result: { refused }, refusalCode: refused.code };
      }

      const result = await requestDefinitionChange(
        context,
        {
          kind: 'define',
          input: {
            ...rest,
            trigger,
            definitionID,
            ...(Object.keys(pinned.pins).length === 0 ? {} : { connections: pinned.pins }),
          },
        },
        toolContext.run.requireUncut,
      );

      if (result.status === 'refused') {
        return {
          status: 'ok',
          result: { refused: parseJSONObject(JSON.stringify(result.refusal)) },
          refusalCode: result.refusal.code,
        };
      }

      const notices = await readDefinitionNotices(context.log.writer.db, [result.changeID], {
        now: context.log.writer.clock.now(),
        readZone: options.readZone,
      });

      const notice = notices.get(result.changeID);

      invariant(notice, 'a define writes a change that has a notice');

      const rendered = notice.rendered;

      invariant(rendered !== null, 'a define writes a change that holds a trigger');

      return addRelatedMemory(
        {
          status: 'ok',
          result: {
            definitionID: result.definitionID,
            rendered,
            next: notice.next,
            changeID: result.shortID,
            ...(result.ruleProposal === undefined ? {} : { ruleProposal: result.ruleProposal }),
          },
        },
        options.relatedMemory,
        { callID: call.callID, text: `${given.name}\n${given.brief}` },
      );
    },
  });
}

// Pins each listed connector tool before the decision point reads the call, so the approval covers
// the pins the saved job holds. A call that names a connection it cannot use ends here, because a
// list approved unresolved could resolve to other pins at save time.
async function resolveDefineConnections(
  options: ChatToolOptions,
  input: JSONObject,
): Promise<InputResolution> {
  const parsed = taskDefineInputSchema.safeParse(input);

  if (!parsed.success) {
    return { status: 'ok', input };
  }

  const usable = await options.connections?.readUsable();

  return pickDefineResolution(input, input, usable ?? {});
}

// A call that lists no connector tool and names no connection keeps its input as it is.
function pickDefineResolution(
  input: JSONObject,
  given: Pick<z.output<typeof taskDefineInputSchema>, 'tools' | 'connections'>,
  usable: UsableConnections,
): InputResolution {
  const pinned = buildConnectionPins({ tools: given.tools, named: given.connections, usable });

  return match(pinned)
    .returnType<InputResolution>()
    .with({ status: 'refused' }, (refused) => ({
      status: 'error',
      message: renderUnusableSentence(refused.unusable),
    }))
    .with({ status: 'pinned' }, (found) =>
      Object.keys(found.pins).length === 0 && given.connections === undefined
        ? { status: 'ok', input }
        : { status: 'ok', input: { ...input, connections: found.pins } },
    )
    .exhaustive();
}

function renderUnusableSentence(unusable: readonly string[]): string {
  return `You cannot use ${unusable.join(', ')}, so the task cannot be pinned to it.`;
}

// A define that sets `memory` to `self_notes` hands the task the self-note write tools, so the call
// adds `policy_widen` to the tool's effects, beside `schedule`: stage 4 then asks before it applies, and a deny rule on
// any effect of the tool still denies at stage 3.
function prepareDefine(input: JSONObject, toolNames: readonly string[]) {
  const parsed = resolvedTaskDefineInputSchema.safeParse(input);

  if (!parsed.success) {
    return { destinations: [] };
  }

  const names = collectHeldToolNames(parsed.data.tools ?? [], toolNames);

  if (names.unknown.length > 0) {
    const refused = { code: 'INVALID', reasons: names.unknown.map(formatUnknownTool) };

    return { result: { refused }, refusalCode: refused.code };
  }

  return parsed.data.memory === 'self_notes'
    ? { destinations: [], effects: ['schedule', 'policy_widen'] as const }
    : { destinations: [] };
}

type TriggerInput = z.output<typeof taskDefineInputSchema>['trigger'];

// An `at` without an offset reads in the owner's zone, and a schedule goes through the schedule
// check, which refuses with the field and a fix.
function checkDefineTrigger(given: TriggerInput, facts: ScheduleFacts) {
  if ('at' in given) {
    return { status: 'ok', trigger: { at: buildOffsetAt(given.at, facts.ownerZone) } } as const;
  }

  const checked = checkSchedule(given.schedule, facts);

  return checked.status === 'ok'
    ? ({ status: 'ok', trigger: { schedule: checked.schedule } } as const)
    : ({
        status: 'refused',
        refused: {
          code: checked.code,
          path: `trigger.schedule.${checked.path}`,
          sentence: checked.sentence,
        },
      } as const);
}
