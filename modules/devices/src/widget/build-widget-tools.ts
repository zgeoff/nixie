import { isJSONWithin, pageDataSchema, pageMessageLimitBytes } from '@heynixie/contract';
import { ProjectError } from '@heynixie/projects';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { defineTool } from '@heynixie/tools/definition';
import { z } from 'zod';
import { sendWidgetMessage } from '../stream/send-widget-message';
import { deviceDeclaration } from '../tool/device-declaration';
import type { DeviceToolOptions } from '../tool/device-tool-options';
import { refuseDevice } from '../tool/refuse-device';
import { publishWidget } from './edit/publish-widget';
import { readPublication } from './edit/read-publication';
import { retireWidget } from './edit/retire-widget';
import { runWidgetWrite } from './edit/run-widget-write';
import { writeInstance } from './edit/write-instance';
import { writeProjectCopy } from './edit/write-project-copy';
import { readWidgetPlacement } from './read-widget-placement';
import { previewWidget } from './read/preview-widget';
import { listWidgets, readWidgetResult } from './read/read-widget-result';
import { refuseProject } from './refuse-project';
import { refuseWidget } from './refuse-widget';
import {
  editSchema,
  instantiateSchema,
  listSchema,
  previewSchema,
  publishSchema,
  readSchema,
  retireSchema,
  sendSchema,
  setInputsSchema,
  writeSchema,
} from './schema/manifest-schema';
import type { WidgetContext, WidgetResult } from './types';
import { WidgetRollbackError } from './widget-rollback-error';

const text = z.string().exactOptional();
const list = z.array(z.looseObject({})).exactOptional();
const instanceResult = z.union([z.string(), z.looseObject({})]);

const output = z.strictObject({
  widget: text,
  instance: text,
  revision: text,
  draft: text,
  published: z.string().nullable().exactOptional(),
  retired: z.boolean().exactOptional(),
  name: text,
  inputs: z.looseObject({}).exactOptional(),
  manifest: z.looseObject({}).exactOptional(),
  path: text,
  body: text,
  encoding: text,
  mediaType: text,
  history: z.array(z.string()).exactOptional(),
  files: list,
  widgets: list,
  instances: z.array(instanceResult).exactOptional(),
  placements: list,
  live: list,
  mounted: z.int().exactOptional(),
  listening: z.int().exactOptional(),
  picture: text,
  errors: z.array(z.string()).exactOptional(),
  next: z.int().exactOptional(),
  sent: z.int().exactOptional(),
  refused: text,
  message: text,
});

const results = {
  widget: 'owner_data',
  instance: 'owner_data',
  revision: 'owner_data',
  draft: 'owner_data',
  published: 'owner_data',
  retired: 'owner_data',
  name: 'owner_data',
  inputs: 'untrusted',
  manifest: 'untrusted',
  path: 'owner_data',
  body: 'untrusted',
  encoding: 'owner_data',
  mediaType: 'owner_data',
  history: 'owner_data',
  files: 'owner_data',
  widgets: 'owner_data',
  instances: 'owner_data',
  placements: 'owner_data',
  live: 'untrusted',
  mounted: 'untrusted',
  listening: 'untrusted',
  picture: 'untrusted',
  errors: 'untrusted',
  next: 'owner_data',
  sent: 'owner_data',
  refused: 'owner_data',
  message: 'owner_data',
} as const;

interface WidgetTool<Schema extends z.ZodType> {
  readonly name: string;
  readonly effect: 'read' | 'write';
  readonly description: string;
  readonly input: Schema;
  readonly content?: readonly string[];
  readonly run: (ctx: WidgetContext, input: z.output<Schema>) => Promise<WidgetResult>;
  readonly prepare?: NonNullable<ToolDefinition['prepare']>;
}

export function buildWidgetTools(options: DeviceToolOptions): readonly ToolDefinition[] {
  const readProjects = options.readProjects;

  if (!readProjects) {
    return [];
  }

  const define = <Schema extends z.ZodType>(tool: WidgetTool<Schema>) =>
    defineTool({
      name: tool.name,
      description: tool.description,
      input: tool.input,
      output,
      execution: 'direct',
      declaration: {
        ...deviceDeclaration,
        effects: [tool.effect],
        content: tool.content ?? [],
        results,
      },
      ...(tool.prepare ? { prepare: tool.prepare } : {}),
      run: async (call, context) => {
        const ctx = {
          options,
          projects: readProjects().forScope('widgets'),
          thread: context.run.thread,
          callSequence: context.callSequence,
        };

        try {
          const answer = await tool.run(ctx, call.input);

          if (answer.refusalCode !== undefined) {
            return { status: 'ok', result: answer.result, refusalCode: answer.refusalCode };
          }

          const copies = answer.copies ?? [];

          return {
            status: 'ok',
            result: answer.result,
            ...(answer.images ? { images: answer.images } : {}),
            ...(copies.length === 0
              ? {}
              : {
                  writeBeside: async (tx, result) => {
                    for (const id of copies) {
                      await writeProjectCopy(tx, id, result);
                    }
                  },
                }),
          };
        } catch (error) {
          return { status: 'ok', ...buildRefusal(error) };
        }
      },
    });

  return [
    define({
      name: 'widget.write',
      effect: 'write',
      description:
        'Creates a draft from a name and files. Use widget and its current revision to replace it, or those two fields with copyFrom to restore an earlier draft. Preview and publish separately.',
      input: writeSchema,
      content: ['files', 'name', 'description', 'sources'],
      run: runWidgetWrite,
    }),
    define({
      name: 'widget.edit',
      effect: 'write',
      description:
        'Applies ordered file and metadata changes to one draft revision. Read the new revision with widget.read before the next edit.',
      input: editSchema,
      content: ['changes'],
      run: runWidgetWrite,
    }),
    define({
      name: 'widget.publish',
      effect: 'write',
      description:
        'Checks the draft and all active instances. Publishes this revision everywhere at once if every check passes.',
      input: publishSchema,
      run: publishWidget,
      prepare: async (input, context) => {
        try {
          const parsed = publishSchema.parse(input);

          const publication = await readPublication(
            {
              options,
              projects: readProjects().forScope('widgets'),
              thread: context.run.thread,
              callSequence: 0,
            },
            parsed,
          );

          if ('refusalCode' in publication) {
            return publication;
          }

          return publication.hosts.length > 0
            ? { destinations: publication.hosts, effects: ['write', 'fetch'] }
            : { destinations: [] };
        } catch (error) {
          return buildRefusal(error);
        }
      },
    }),
    define({
      name: 'widget.instantiate',
      effect: 'write',
      description:
        'Makes a named instance of a published widget with its own saved inputs. Place the instance on one or more screens with device.region.',
      input: instantiateSchema,
      content: ['name', 'inputs'],
      run: (ctx, input) => writeInstance(ctx, input),
    }),
    define({
      name: 'widget.set_inputs',
      effect: 'write',
      description:
        'Updates saved inputs everywhere this instance appears. Replaces each supplied top-level field, including nested values and null. Set replace to true to discard omitted fields. Supply name to rename the instance. mounted counts reporting views and listening counts those with onInputsChanged. Neither confirms the update ran.',
      input: setInputsSchema,
      content: ['inputs', 'name'],
      run: (ctx, input) => writeInstance(ctx, input),
    }),
    define({
      name: 'widget.send',
      effect: 'write',
      description:
        'Sends one message to each mounted view of an instance and returns the number sent. Nothing queues or replays. A send does not confirm that the page handled it.',
      input: sendSchema,
      content: ['data'],
      run: sendWidget,
    }),
    define({
      name: 'widget.list',
      effect: 'read',
      description:
        'Lists widgets, or the instances and placements of one widget. Pass next as offset for another page.',
      input: listSchema,
      run: listWidgets,
    }),
    define({
      name: 'widget.read',
      effect: 'read',
      description:
        'Reads a widget manifest and files, a path in a revision, history with history:true, or saved instance inputs and placements. For an instance, live lists each reporting view’s revision, last received inputs, handlers and region errors. Pass next as offset for another page. File pages default to 16 Ki characters.',
      input: readSchema,
      run: readWidgetResult,
    }),
    define({
      name: 'widget.preview',
      effect: 'read',
      description:
        'Renders a draft or earlier revision with sample inputs, or a published instance with saved inputs, without contacting live data sources. Returns a picture and render errors.',
      input: previewSchema,
      content: ['inputs'],
      run: previewWidget,
    }),
    define({
      name: 'widget.retire',
      effect: 'write',
      description:
        'Retires a detached instance or a widget without active instances. Lists what still uses it. Pass retired:false to restore it, with replacement inputs if the published schema changed.',
      input: retireSchema,
      content: ['inputs'],
      run: retireWidget,
    }),
  ];
}

function buildRefusal(error: unknown) {
  if (error instanceof WidgetRollbackError) {
    return refuseWidget(error.code, error.message);
  }

  if (error instanceof ProjectError) {
    return refuseProject(error.failure);
  }

  if (error instanceof z.ZodError) {
    return refuseDevice('INVALID', z.prettifyError(error));
  }

  throw error;
}

async function sendWidget(
  ctx: WidgetContext,
  input: z.output<typeof sendSchema>,
): Promise<WidgetResult> {
  const held = await readWidgetPlacement(ctx.options.log, input.instance);

  if (!held) {
    return refuseWidget('MISSING', 'Choose a published instance.');
  }

  if (!isJSONWithin(input.data, pageMessageLimitBytes)) {
    return refuseWidget('TOO_LARGE', 'Send at most 16 KiB of JSON.');
  }

  const data = pageDataSchema.parse(input.data);

  const sent = await sendWidgetMessage(ctx.options, held.instance, data);

  return { result: { sent } };
}
