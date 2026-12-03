import type { ToolCall, ToolContext, ToolDefinition } from '@heynixie/tools/definition';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { GatedRememberRequest, ModelWriteStore } from '../gate/gate-context';
import { labelInputSchema } from '../label/label-input-schema';
import { pickTopicSpelling } from '../label/pick-topic-spelling';
import type { ItemIDStore, Labels } from '../types';
import { TextLimitError } from '../utils/error/text-limit-error';
import { readItemIDs } from '../utils/item/read-item-ids';
import { makeInputRecorder } from '../utils/make-input-recorder';
import { memoryWriteOutput } from '../utils/memory-write-output';
import { parseUntilInput } from '../utils/parse-until-input';
import { untilInputSchema } from '../utils/schema/until-input-schema';
import { buildWriteCaller } from '../write/build-write-caller';
import { findTextLimitError } from '../write/find-text-limit-error';
import { resolveWriteFacts } from '../write/resolve-write-facts';
import { runWriteCall } from '../write/run-write-call';
import { changeOfMindGuidance } from './change-of-mind-guidance';

const editDescription =
  'Rewrites a memory item as a new version, and keeps the old version in its history. Use it ' +
  'when a fact changed, was wrong, or sits under the wrong subject or labels. To add a fact, use ' +
  'memory.remember; to drop one, use memory.retire. Back new text with ' +
  "{{ owner.name }}'s exact words, in quote and eventID. Without them, or for a move to another " +
  "subject, the edit waits for {{ owner.name }}'s review unless an allow rule covers it. To " +
  `split an item that holds 2 facts, edit it down to one and remember the other. ${changeOfMindGuidance}`;

const editInput = {
  type: 'object',
  properties: {
    itemID: {
      type: 'string',
      description: 'The ID of the item, as memory.recall shows it, such as k3v9q2m7xa.',
    },
    version: {
      type: 'integer',
      minimum: 1,
      description:
        'The version you read with memory.recall, such as 3. The edit fails when the item ' +
        'changed after you read it.',
    },
    text: {
      type: 'string',
      minLength: 1,
      description:
        'The whole new text, which replaces the old. At most 6,000 characters for a self-note ' +
        'and 2,000 for anything else. Leave it out to change only labels, and then pass no ' +
        'quote, eventID, until or subject.',
    },
    gist: {
      ...labelInputSchema.gist,
      description: `${labelInputSchema.gist.description} Leave it out to keep it.`,
    },
    topic: {
      ...labelInputSchema.itemTopic,
      description: `${labelInputSchema.itemTopic.description} Leave it out to keep it.`,
    },
    triggers: {
      ...labelInputSchema.triggers,
      description:
        `${labelInputSchema.triggers.description} The list replaces the old one, so [] clears ` +
        'it. Leave it out to keep the old list.',
    },
    quote: {
      type: 'string',
      minLength: 1,
      maxLength: 2000,
      description:
        "The exact words from one of {{ owner.name }}'s own messages that state the new text.",
    },
    eventID: {
      type: 'string',
      pattern: '^#?[1-9][0-9]{0,14}$',
      description:
        "The eventID of the quoted message: the number after # in its stamp, or a log.read entry's " +
        'eventID, such as 4182.',
    },
    until: {
      ...untilInputSchema,
      type: ['string', 'null'],
      description:
        `${untilInputSchema.description} Pass null when the fact no longer ends, such as after ` +
        '"actually I\'m staying on". Leave it out to keep the item\'s end time.',
    },
    subject: {
      type: 'string',
      enum: ['owner', 'self', 'shared'],
      description:
        'The subject to move the item to, when it sits under the wrong one. Leave it out to keep ' +
        'its subject.',
    },
  },
  required: ['itemID', 'version'],
  additionalProperties: false,
};

const editArguments = z.object({
  itemID: z.string(),
  version: z.int(),
  text: z.string().optional(),
  gist: z.string().optional(),
  topic: z.string().optional(),
  triggers: z.array(z.string()).optional(),
  quote: z.string().optional(),
  eventID: z.string().optional(),
  until: z.string().nullable().optional(),
  subject: z.enum(['owner', 'self', 'shared']).optional(),
});

export function buildEditTool(memory: ModelWriteStore & ItemIDStore): ToolDefinition {
  return {
    name: 'memory.edit',
    description: editDescription,
    input: editInput,
    output: memoryWriteOutput,
    declaration: {
      effects: ['memory_write'],
      destinations: [],
      amount: null,
      content: ['text', 'quote', 'gist', 'topic', 'triggers'],
      results: {
        status: 'owner_data',
        itemID: 'owner_data',
        version: 'owner_data',
        proposalID: 'owner_data',
        reason: 'owner_data',
        merged: 'owner_data',
      },
    },
    execution: 'direct',

    recordInput: makeInputRecorder(['text', 'quote', 'gist', 'topic', 'triggers']),
    resolvePolicyFacts: (rawInput, context) =>
      resolveWriteFacts(async () => {
        const input = editArguments.parse(rawInput);

        const [itemID = input.itemID] = await readItemIDs(memory, [input.itemID]);
        const itemSubject = await memory.writes.readItemSubject(itemID);

        const subject = input.subject ?? itemSubject;

        const limitError =
          input.text === undefined ? null : findTextLimitError(input.text, subject, true);

        if (limitError !== null) {
          throw new TextLimitError(limitError);
        }

        return {
          sources: await memory.writes.readRememberSources(
            buildEditRequest(input, itemID, undefined, context),
          ),
          args: { ...rawInput, subject },
        };
      }),
    run: async (call: ToolCall, context: ToolContext) => {
      const input = editArguments.parse(call.input);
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
              ...(context.verdict === undefined ? {} : { verdict: context.verdict }),
            });
          }

          return memory.writes.remember({
            ...buildEditRequest(input, itemID, parsed.until, context),
            ...(labels === null ? {} : { labels }),
          });
        },
        itemID,
      );
    },
  };
}

function buildEditRequest(
  input: z.infer<typeof editArguments>,
  itemID: string,
  until: number | null | undefined,
  context: Pick<ToolContext, 'run' | 'verdict'>,
): GatedRememberRequest {
  return {
    text: input.text ?? '',
    target: { itemID, version: input.version },
    caller: buildWriteCaller(context, 'memory.edit'),
    ...(context.verdict === undefined ? {} : { verdict: context.verdict }),
    ...(input.quote === undefined ? {} : { quote: input.quote }),
    ...(input.eventID === undefined ? {} : { eventID: Number(input.eventID.replace(/^#/u, '')) }),
    ...(until === undefined ? {} : { until }),
    ...(input.subject === undefined ? {} : { subject: input.subject }),
  };
}

type EditInput = z.infer<typeof editArguments>;

const labelOnlyRefusal =
  'refused: an edit of labels only, with no text, takes none of quote, eventID, until and subject';

function pickLabelRefusal(input: EditInput): string | null {
  const hasLabel =
    input.gist !== undefined || input.topic !== undefined || input.triggers !== undefined;

  if (input.text === undefined && !hasLabel) {
    return 'refused: pass text, gist, topic or triggers';
  }

  const isLabelOnly = input.text === undefined;

  const hasTextOnlyField =
    input.quote !== undefined ||
    input.eventID !== undefined ||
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
