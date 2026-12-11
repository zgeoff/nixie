import { defineTool } from '@heynixie/tools/definition';
import type { ToolContext, ToolDefinition } from '@heynixie/tools/definition';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { labelInputSchema } from '../label/label-input-schema';
import { pickTopicSpelling } from '../label/pick-topic-spelling';
import type { ItemIDStore, Labels } from '../types';
import { TextLimitError } from '../utils/error/text-limit-error';
import { readItemIDs } from '../utils/item/read-item-ids';
import { makeInputRecorder } from '../utils/make-input-recorder';
import { memoryWriteOutput } from '../utils/memory-write-output';
import { parseUntilInput } from '../utils/parse-until-input';
import { eventIDInputSchema, toEventSequences } from '../utils/schema/event-id-input-schema';
import { itemInputSchema } from '../utils/schema/item-input-schema';
import { untilInputSchema } from '../utils/schema/until-input-schema';
import { buildWriteCaller } from '../write/build-write-caller';
import { collectWriteSources } from '../write/collect-write-sources';
import { findTextLimitError } from '../write/find-text-limit-error';
import { resolveWriteFacts } from '../write/resolve-write-facts';
import { runWriteCall } from '../write/run-write-call';
import type { ModelWriteStore, RememberWrite } from '../write/types';
import { changeOfMindGuidance } from './change-of-mind-guidance';

const editDescription =
  'Rewrites a memory item as a new version, keeps the old version in its history, and returns ' +
  'the item and its version. Use it when a fact changed, was wrong, or sits under the wrong ' +
  'subject or labels. The new version keeps the events the item already cites. When the edit ' +
  'brings in a fact from other events, cite them in eventIDs, so {{ owner.name }} can check ' +
  'the memory later against where it came from. To merge items that say the same thing, edit ' +
  'the one that stays and name the others in mergedItemIDs. To add a fact, use ' +
  'memory.remember; to drop one, use memory.retire. To split an item that holds 2 facts, edit ' +
  'it down to one and ' +
  `remember the other. ${changeOfMindGuidance}`;

const editInput = z.strictObject({
  itemID: itemInputSchema.itemID,
  version: itemInputSchema.version,
  text: z
    .string()
    .min(1)
    .exactOptional()
    .describe(
      'The whole new text, which replaces the old. At most 6,000 characters when the item ends ' +
        'up a self-note, and 2,000 otherwise. Leave it out to change only labels, and then pass ' +
        'no eventIDs, until or subject.',
    ),
  gist: labelInputSchema.gist
    .exactOptional()
    .describe(`${labelInputSchema.gist.description} Leave it out to keep it.`),
  topic: labelInputSchema.itemTopic
    .exactOptional()
    .describe(`${labelInputSchema.itemTopic.description} Leave it out to keep it.`),
  triggers: labelInputSchema.triggers
    .exactOptional()
    .describe(
      `${labelInputSchema.triggers.description} The list replaces the old one, so [] clears ` +
        'it. Leave it out to keep the old list.',
    ),
  eventIDs: z
    .array(eventIDInputSchema)
    .max(20)
    .exactOptional()
    .describe(
      'The events that the new text brings in, at most 20: a message of {{ owner.name }}, one of ' +
        'your replies, a tool result or a task message. They add to the events the item already ' +
        'cites. Leave it out when the edit brings in no new fact. An event that log.read cannot ' +
        'open, such as a forgotten one, changes nothing and comes back as UNKNOWN_EVENT.',
    ),
  mergedItemIDs: z
    .array(itemInputSchema.itemID)
    .min(1)
    .max(20)
    .exactOptional()
    .describe(
      'The items whose facts the new text takes in, when you merge items that say the same ' +
        'thing. The new version keeps the events each one cites, so you need not list them in ' +
        'eventIDs. Retire each merged item only after this edit applies.',
    ),
  until: untilInputSchema
    .nullable()
    .exactOptional()
    .describe(
      `${untilInputSchema.description} Pass null when the fact no longer ends, such as after ` +
        '"actually I\'m staying on". Leave it out to keep the item\'s end time.',
    ),
  subject: itemInputSchema.subject
    .exactOptional()
    .describe(
      'The subject to move the item to, when it sits under the wrong one: owner for a fact ' +
        'about {{ owner.name }}, shared for what you and {{ owner.name }} share, self for your ' +
        'self-notes. Leave it out to keep its subject.',
    ),
});

export function buildEditTool(memory: ModelWriteStore & ItemIDStore): ToolDefinition {
  return defineTool({
    name: 'memory.edit',
    loaded: true,
    description: editDescription,
    input: editInput,
    output: memoryWriteOutput,
    declaration: {
      effects: ['memory_write'],
      destinations: [],
      amount: null,
      content: ['text', 'gist', 'topic', 'triggers'],
      results: {
        status: 'owner_data',
        itemID: 'owner_data',
        version: 'owner_data',
      },
    },
    execution: 'direct',

    recordInput: makeInputRecorder(['text', 'gist', 'topic', 'triggers']),
    resolvePolicyFacts: (rawInput, tool) =>
      resolveWriteFacts(async () => {
        const input = editInput.parse(rawInput);

        const [itemID = input.itemID] = await readItemIDs(memory, [input.itemID]);
        const itemSubject = await memory.writes.readItemSubject(itemID);

        const subject = input.subject ?? itemSubject;

        const limitError =
          input.text === undefined ? null : findTextLimitError(input.text, subject, true);

        if (limitError !== null) {
          throw new TextLimitError(limitError);
        }

        const mergedItemIDs = await readItemIDs(memory, input.mergedItemIDs ?? []);
        const merged = await memory.writes.readItemSources(mergedItemIDs);

        const cited = await memory.writes.readCitedSources([
          ...toEventSequences(input.eventIDs ?? []),
          ...merged.map((source) => source.eventID),
        ]);

        return {
          args: { ...rawInput, subject },
          sources: collectWriteSources(tool.run, cited.ruleSources),
        };
      }),
    run: async (call, context) => {
      const input = call.input;
      const parsed = parseUntilInput(input.until);

      if (parsed.status === 'invalid') {
        return { status: 'error', message: parsed.message };
      }

      const refusal = pickLabelRefusal(input);

      if (refusal !== null) {
        return { status: 'error', message: refusal };
      }

      const [itemID = input.itemID] = await readItemIDs(memory, [input.itemID]);

      return runWriteCall(
        memory,
        async () => {
          const labels = await mergeLabels(memory.writes, itemID, input);

          if (input.text === undefined) {
            invariant(labels, 'an edit with no text and no label is refused before it runs');

            return memory.writes.editLabels({
              target: { itemID, version: input.version },
              labels,
              caller: buildWriteCaller(context, 'memory.edit'),
            });
          }

          const mergedItemIDs = await readItemIDs(memory, input.mergedItemIDs ?? []);

          return memory.writes.remember({
            ...buildEditWrite(input, itemID, parsed.until, context),
            ...(mergedItemIDs.length === 0 ? {} : { mergedItemIDs }),
            ...(labels === null ? {} : { labels }),
          });
        },
        itemID,
      );
    },
  });
}

type EditInput = z.output<typeof editInput>;

const labelOnlyRefusal =
  'refused: an edit of labels only, with no text, takes none of eventIDs, mergedItemIDs, until ' +
  'and subject';

function pickLabelRefusal(input: EditInput): string | null {
  const hasLabel =
    input.gist !== undefined || input.topic !== undefined || input.triggers !== undefined;

  if (input.text === undefined && !hasLabel) {
    return 'refused: pass text, gist, topic or triggers';
  }

  const isLabelOnly = input.text === undefined;

  const hasTextOnlyField =
    input.eventIDs !== undefined ||
    input.mergedItemIDs !== undefined ||
    input.until !== undefined ||
    input.subject !== undefined;

  return isLabelOnly && hasTextOnlyField ? labelOnlyRefusal : null;
}

// The whole label set of the call: a label it omits keeps the item's value. Null when the call
// passes none.
async function mergeLabels(
  memory: Pick<ModelWriteStore['writes'], 'readItemLabels' | 'readTopics'>,
  itemID: string,
  input: EditInput,
): Promise<Labels | null> {
  if (input.gist === undefined && input.topic === undefined && input.triggers === undefined) {
    return null;
  }

  const current = await memory.readItemLabels(itemID);

  const topics = input.topic === undefined ? [] : await memory.readTopics(itemID);
  const topic = input.topic === undefined ? current.topic : pickTopicSpelling(input.topic, topics);

  return {
    gist: input.gist ?? current.gist,
    topic,
    triggers: input.triggers ?? current.triggers,
  };
}

function buildEditWrite(
  input: EditInput,
  itemID: string,
  until: number | null | undefined,
  context: Pick<ToolContext, 'run'>,
): RememberWrite {
  return {
    text: input.text ?? '',
    eventIDs: toEventSequences(input.eventIDs ?? []),
    target: { itemID, version: input.version },
    caller: buildWriteCaller(context, 'memory.edit'),
    ...(until === undefined ? {} : { until }),
    ...(input.subject === undefined ? {} : { subject: input.subject }),
  };
}
