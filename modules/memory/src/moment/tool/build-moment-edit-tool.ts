import type { JSONObject } from '@heynixie/log/records';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildHiddenUUIDs } from '../../utils/build-hidden-uuids';
import { makeInputRecorder } from '../../utils/make-input-recorder';
import type { MomentChange } from '../../utils/moment-context';
import { buildMomentCaller } from '../build-moment-caller';
import { renderMomentRefusal } from '../render-moment-refusal';
import type { MomentStore } from '../store/build-moment-store';
import { momentInputSchema } from './moment-input-schema';

const editArguments = z.object({
  momentID: z.string(),
  version: z.int(),
  title: z.string().optional(),
  firstEventID: z.string().optional(),
  lastEventID: z.string().optional(),
  reflection: z.string().optional(),
  reflectionID: z.string().optional(),
});

export function buildMomentEditTool(moments: Pick<MomentStore, 'edit'>): ToolDefinition {
  return {
    name: 'moment.edit',
    description:
      'Changes one thing about a moment, and returns its new version: its title, its first ' +
      'and last records, or your reflection. A reflection is your reading of the moment, ' +
      'written after you read its stretch again, and nixie labels it with your model and the ' +
      'date. Use it to add a reflection to a moment you kept, or to fix its title or edges. ' +
      'You can rewrite only a reflection your model wrote, so add your own beside one ' +
      "another model wrote. Only {{ owner.name }} writes the moment's note.",
    input: {
      type: 'object',
      properties: {
        momentID: momentInputSchema.momentID,
        version: momentInputSchema.version,
        title: {
          ...momentInputSchema.title,
          description: 'A new title, up to 120 characters. Pass it as the one change.',
        },
        firstEventID: {
          ...momentInputSchema.firstEventID,
          description:
            'The eventID of the new first record, in the conversation of the moment, such as ' +
            '4182. Pass it with lastEventID as the one change.',
        },
        lastEventID: {
          ...momentInputSchema.lastEventID,
          description:
            'The eventID of the new last record, no earlier than the first, such as 4190. Pass ' +
            'it with firstEventID.',
        },
        reflection: {
          type: 'string',
          minLength: 1,
          maxLength: 4000,
          description:
            'Your reading of the moment, up to 4,000 characters, such as why the decision ' +
            'went the way it did. Pass it as the one change.',
        },
        reflectionID: {
          type: 'string',
          description:
            'The ID of a reflection of yours to rewrite, as moment.read shows it, such as ' +
            'r4k8v2m6xa. Pass it with reflection. Leave it out to add a new reflection.',
        },
      },
      required: ['momentID', 'version'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        momentID: { type: 'string' },
        version: { type: 'integer' },
        reflectionID: { type: 'string' },
      },
      required: ['momentID', 'version'],
      additionalProperties: false,
    },
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: ['title', 'reflection'],
      results: { momentID: 'owner_data', version: 'owner_data', reflectionID: 'owner_data' },
    },
    execution: 'direct',

    recordInput: makeInputRecorder(['title', 'reflection']),
    run: async (call, context) => {
      const input = editArguments.parse(call.input);
      const change = findMomentChange(input);

      if (change === null) {
        return {
          status: 'error',
          message:
            'pass exactly one change: title, both firstEventID and lastEventID, or reflection',
        };
      }

      const edited = await moments.edit({
        caller: buildMomentCaller(context),
        target: { momentID: input.momentID, version: input.version },
        change,
      });

      if (edited.status === 'refused') {
        return { status: 'error', message: renderMomentRefusal(edited.reason) };
      }

      const reflection: JSONObject =
        edited.reflectionID === undefined ? {} : { reflectionID: edited.reflectionID };

      return {
        status: 'ok',
        result: { momentID: edited.shortID, version: edited.version, ...reflection },
        record: { momentID: edited.shortID, version: edited.version, ...reflection },
        ...buildHiddenUUIDs([[edited.shortID, edited.momentID]]),
      };
    },
  };
}

type EditArguments = z.infer<typeof editArguments>;

function findMomentChange(input: EditArguments): MomentChange | null {
  const hasEdges = input.firstEventID !== undefined || input.lastEventID !== undefined;
  const hasReflection = input.reflection !== undefined || input.reflectionID !== undefined;
  const changeCount = [input.title !== undefined, hasEdges, hasReflection].filter(Boolean).length;

  if (changeCount !== 1) {
    return null;
  }

  if (input.title !== undefined) {
    return { kind: 'title', title: input.title };
  }

  if (input.firstEventID !== undefined && input.lastEventID !== undefined) {
    return {
      kind: 'edges',
      firstSequence: Number(input.firstEventID),
      lastSequence: Number(input.lastEventID),
    };
  }

  if (input.reflection === undefined) {
    return null;
  }

  return {
    kind: 'reflection',
    text: input.reflection,
    ...(input.reflectionID === undefined ? {} : { reflectionID: input.reflectionID }),
  };
}
