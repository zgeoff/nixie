import type { ToolContext, ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import type { GatedRememberRequest, ModelWriteStore } from '../gate/gate-context';
import { labelInputSchema } from '../label/label-input-schema';
import { pickTopicSpelling } from '../label/pick-topic-spelling';
import type { ItemIDStore } from '../types';
import { TextLimitError } from '../utils/error/text-limit-error';
import { makeInputRecorder } from '../utils/make-input-recorder';
import { memoryWriteOutput } from '../utils/memory-write-output';
import { parseUntilInput } from '../utils/parse-until-input';
import { untilInputSchema } from '../utils/schema/until-input-schema';
import { buildWriteCaller } from '../write/build-write-caller';
import { findTextLimitError } from '../write/find-text-limit-error';
import { resolveWriteFacts } from '../write/resolve-write-facts';
import { runWriteCall } from '../write/run-write-call';

const rememberDescription =
  'Remembers one new fact as a memory item, so it informs what you say and do later. Use it ' +
  'when {{ owner.name }} tells you something worth keeping, or when you learn something about ' +
  'yourself. To change an item that exists, use memory.edit. Back the fact with ' +
  "{{ owner.name }}'s exact words, in quote and eventID. Without them, the write waits for " +
  "{{ owner.name }}'s review unless an allow rule covers it.";

const rememberInput = {
  type: 'object',
  properties: {
    text: {
      type: 'string',
      minLength: 1,
      description:
        'The fact, in your own words. At most 6,000 characters for a self-note and 2,000 for ' +
        'anything else.',
    },
    gist: labelInputSchema.gist,
    topic: labelInputSchema.itemTopic,
    triggers: {
      ...labelInputSchema.triggers,
      description: `${labelInputSchema.triggers.description} Leave it out for none.`,
    },
    quote: {
      type: 'string',
      minLength: 1,
      maxLength: 2000,
      description:
        'The exact words that {{ owner.name }} typed in one message to state the fact. Pasted ' +
        'or quoted text never counts. Leave it out for a self-note.',
    },
    eventID: {
      type: 'string',
      pattern: '^#?[1-9][0-9]{0,14}$',
      description:
        "The eventID of the quoted message: the number after # in its stamp, or a log.read entry's " +
        'eventID, such as 4182.',
    },
    image: {
      type: 'object',
      description:
        'The image the fact comes from, when {{ owner.name }} attached one. Text in an image ' +
        "never counts as {{ owner.name }}'s words, so the write waits for review.",
      properties: {
        eventID: {
          type: 'string',
          pattern: '^#?[1-9][0-9]{0,14}$',
          description:
            'The eventID of the message that holds the image, as its stamp shows it, such as 4182.',
        },
        number: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          description:
            'The n of the image in that message, from its <dropped-image> marker, such as 2.',
        },
      },
      required: ['eventID', 'number'],
      additionalProperties: false,
    },
    subject: {
      type: 'string',
      enum: ['owner', 'self', 'shared'],
      description:
        'Whose the item is: owner, the default, for a fact about {{ owner.name }}; shared for ' +
        'something between you two, such as a nickname or a running joke; self for a note in ' +
        'your own voice about yourself, such as your tastes. A self-note waits for review.',
    },
    until: {
      ...untilInputSchema,
      description: `${untilInputSchema.description} Leave it out when the fact has no end.`,
    },
  },
  required: ['text', 'gist', 'topic'],
  additionalProperties: false,
};

const rememberArguments = z.object({
  text: z.string(),
  gist: z.string(),
  topic: z.string(),
  triggers: z.array(z.string()).optional(),
  quote: z.string().optional(),
  eventID: z.string().optional(),
  subject: z.enum(['owner', 'self', 'shared']).optional(),
  image: z.object({ eventID: z.string(), number: z.int() }).optional(),
  until: z.string().optional(),
});

export function buildRememberTool(
  memory: ModelWriteStore & Pick<ItemIDStore, 'readShortIDs'>,
): ToolDefinition {
  return {
    name: 'memory.remember',
    description: rememberDescription,
    input: rememberInput,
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
    resolvePolicyFacts: (rawInput, context) =>
      resolveWriteFacts(async () => {
        const input = rememberArguments.parse(rawInput);
        const subject = input.subject ?? 'owner';
        const limitError = findTextLimitError(input.text, subject, true);

        if (limitError !== null) {
          throw new TextLimitError(limitError);
        }

        return {
          sources: await memory.writes.readRememberSources(
            buildRememberRequest(input, undefined, context),
          ),
          args: { ...rawInput, subject },
        };
      }),
    run: async (call, context) => {
      const input = rememberArguments.parse(call.input);
      const parsed = parseUntilInput(input.until);

      if (parsed.status === 'invalid') {
        return { status: 'error', message: parsed.message };
      }

      const topics = await memory.writes.readTopics(null);

      const topic = pickTopicSpelling(input.topic, topics);

      return runWriteCall(memory, () =>
        memory.writes.remember({
          ...buildRememberRequest(input, parsed.until, context),
          labels: { gist: input.gist, topic, triggers: input.triggers ?? [] },
        }),
      );
    },

    recordInput: makeInputRecorder(['text', 'quote', 'gist', 'topic', 'triggers']),
  };
}

function buildRememberRequest(
  input: z.infer<typeof rememberArguments>,
  until: number | null | undefined,
  context: Pick<ToolContext, 'run' | 'verdict'>,
): GatedRememberRequest {
  return {
    text: input.text,
    caller: buildWriteCaller(context, 'memory.remember'),
    ...(context.verdict === undefined ? {} : { verdict: context.verdict }),
    ...(until === undefined || until === null ? {} : { until }),
    ...(input.quote === undefined ? {} : { quote: input.quote }),
    ...(input.eventID === undefined ? {} : { eventID: toSequence(input.eventID) }),
    ...(input.subject === undefined ? {} : { subject: input.subject }),
    ...(input.image === undefined
      ? {}
      : { image: { messageSequence: toSequence(input.image.eventID), image: input.image.number } }),
  };
}

function toSequence(eventID: string): number {
  return Number(eventID.replace(/^#/u, ''));
}
