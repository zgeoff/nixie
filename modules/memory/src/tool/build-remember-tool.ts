import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolContext, ToolDefinition } from '@heynixie/tools/definition';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { labelInputSchema } from '../label/label-input-schema';
import { pickTopicSpelling } from '../label/pick-topic-spelling';
import type { ItemIDStore } from '../types';
import { TextLimitError } from '../utils/error/text-limit-error';
import { makeInputRecorder } from '../utils/make-input-recorder';
import { memoryWriteOutput } from '../utils/memory-write-output';
import { parseUntilInput } from '../utils/parse-until-input';
import { eventIDInputSchema, toEventSequences } from '../utils/schema/event-id-input-schema';
import { untilInputSchema } from '../utils/schema/until-input-schema';
import { buildWriteCaller } from '../write/build-write-caller';
import { collectCitedEventIDs } from '../write/collect-cited-event-ids';
import { collectWriteSources } from '../write/collect-write-sources';
import { findTextLimitError } from '../write/find-text-limit-error';
import { resolveWriteFacts } from '../write/resolve-write-facts';
import { runWriteCall } from '../write/run-write-call';
import type { ImageRef, ModelWriteStore, RememberWrite } from '../write/types';

const rememberDescription =
  'Remembers one new fact as a memory item, so it informs what you say and do later, and ' +
  'returns the item and its version. Use it when {{ owner.name }} tells you something worth ' +
  'keeping, or when you learn something about yourself. Cite in eventIDs each event the fact ' +
  'came from, such as a message of {{ owner.name }} or a tool result, so {{ owner.name }} can ' +
  'check the memory later against where it came from. To change an item that exists, use ' +
  'memory.edit.';

const rememberInput = z.strictObject({
  text: z
    .string()
    .min(1)
    .describe(
      'The fact, in your own words. At most 6,000 characters for a self-note and 2,000 for anything else.',
    ),
  gist: labelInputSchema.gist,
  topic: labelInputSchema.itemTopic,
  triggers: labelInputSchema.triggers
    .exactOptional()
    .describe(`${labelInputSchema.triggers.description} Leave it out for none.`),
  eventIDs: z
    .array(eventIDInputSchema)
    .min(1)
    .max(20)
    .describe(
      'The events the fact came from, 1 to 20: a message of {{ owner.name }}, one of your ' +
        'replies, a tool result or a task message. Cite each event that backs the fact, since ' +
        'nixie labels the memory by these events. An event that log.read cannot open, such as a ' +
        'forgotten one, changes nothing and comes back as UNKNOWN_EVENT.',
    ),
  image: z
    .strictObject({
      eventID: eventIDInputSchema.describe(
        'The eventID of the message that holds the image, as its stamp shows it, such as 4182.',
      ),
      number: wholeNumber()
        .min(1)
        .max(100)
        .describe(
          'The n of the image in that message, from its <dropped-image> marker, such as 2.',
        ),
    })
    .exactOptional()
    .describe(
      'The image the fact comes from, when {{ owner.name }} attached one. Cite the message that ' +
        'holds the image in eventIDs too.',
    ),
  subject: z
    .enum(['owner', 'self', 'shared'])
    .exactOptional()
    .describe(
      'Whose the item is: owner, the default, for a fact about {{ owner.name }}; shared ' +
        'for something between you two, such as a nickname or a running joke; self for a ' +
        'note in your own voice about yourself, such as your tastes.',
    ),
  until: untilInputSchema
    .exactOptional()
    .describe(`${untilInputSchema.description} Leave it out when the fact has no end.`),
});

const rememberArguments = z.object({
  text: z.string(),
  gist: z.string(),
  topic: z.string(),
  triggers: z.array(z.string()).optional(),
  eventIDs: z.array(z.string()),
  subject: z.enum(['owner', 'self', 'shared']).optional(),
  image: z.object({ eventID: z.string(), number: wholeNumber() }).optional(),
  until: z.string().optional(),
});

export function buildRememberTool(
  memory: ModelWriteStore & Pick<ItemIDStore, 'readShortIDs'>,
): ToolDefinition {
  return defineTool({
    name: 'memory.remember',
    loaded: true,
    description: rememberDescription,
    input: rememberInput,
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
    resolvePolicyFacts: (rawInput, tool) =>
      resolveWriteFacts(async () => {
        const input = rememberArguments.parse(rawInput);
        const subject = input.subject ?? 'owner';
        const limitError = findTextLimitError(input.text, subject, true);

        if (limitError !== null) {
          throw new TextLimitError(limitError);
        }

        const cited = await memory.writes.readCitedSources(
          collectCitedEventIDs(toEventSequences(input.eventIDs), toImageRef(input.image)),
        );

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

      const topics = await memory.writes.readTopics(null);

      const topic = pickTopicSpelling(input.topic, topics);

      return runWriteCall(memory, () =>
        memory.writes.remember({
          ...buildRememberWrite(input, parsed.until, context),
          labels: { gist: input.gist, topic, triggers: input.triggers ?? [] },
        }),
      );
    },
    recordInput: makeInputRecorder(['text', 'gist', 'topic', 'triggers']),
  });
}

type RememberArguments = z.infer<typeof rememberArguments>;

function toImageRef(image: RememberArguments['image']): ImageRef | undefined {
  if (image === undefined) {
    return undefined;
  }

  const [messageSequence] = toEventSequences([image.eventID]);

  invariant(messageSequence !== undefined, 'one event ID maps to one sequence');

  return { messageSequence, image: image.number };
}

function buildRememberWrite(
  input: RememberArguments,
  until: number | null | undefined,
  context: Pick<ToolContext, 'run'>,
): RememberWrite {
  const image = toImageRef(input.image);

  return {
    text: input.text,
    eventIDs: toEventSequences(input.eventIDs),
    caller: buildWriteCaller(context, 'memory.remember'),
    ...(until === undefined || until === null ? {} : { until }),
    ...(input.subject === undefined ? {} : { subject: input.subject }),
    ...(image === undefined ? {} : { image }),
  };
}
