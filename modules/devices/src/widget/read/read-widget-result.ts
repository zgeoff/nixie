import type { JSONValue } from '@heynixie/log/records';
import type { z } from 'zod';
import { z as schema } from 'zod';
import { readWidgetReferences } from '../../layout/read-widget-references';
import { refuseWidget } from '../refuse-widget';
import type { listSchema, readSchema } from '../schema/manifest-schema';
import type { WidgetContext, WidgetResult, WidgetTables } from '../types';
import { isWidgetText } from './is-widget-text';
import { readDraft } from './read-draft';
import { readInstance } from './read-instance';
import { readWidget } from './read-widget';

type Read = z.output<typeof readSchema>;

type List = z.output<typeof listSchema>;

export async function readWidgetResult(ctx: WidgetContext, input: Read): Promise<WidgetResult> {
  const offset = input.offset ?? 0;

  if (input.instance !== undefined) {
    if (
      input.widget !== undefined ||
      input.revision !== undefined ||
      input.history !== undefined ||
      input.path !== undefined
    ) {
      return refuseWidget('TARGET', 'Give only the instance ID or name to read inputs.');
    }

    const held = await readInstance(ctx.options.log, input.instance);

    if (!held) {
      return refuseWidget('MISSING', 'Unknown instance.');
    }

    const placements = await readWidgetReferences(
      ctx.options.log.writer.db,
      held.row.instance_id,
      ctx.options.clock.now(),
    );

    const streams = ctx.options.streams;
    const views = streams.readViews(held.row.instance_id);
    const page = views.slice(offset, offset + (input.limit ?? 20));

    return {
      result: {
        widget: held.row.widget_id,
        live: page.map((view) => ({
          device: view.device,
          region: view.region,
          revision: view.revision,
          inputs: view.inputs,
          handlers: view.handlers,
          reportedAt: new Date(view.reportedAtMs).toISOString(),
          errors: streams.errors
            .read(view.device, new Map([[view.region, view.shown]]))
            .map((error) => ({
              message: error.message,
              at: new Date(error.atMs).toISOString(),
            })),
        })),
        ...buildNext(offset, page.length, views.length - offset),
        instance: held.row.instance_id,
        retired: held.row.retired === 1,
        ...held.state,
        placements: placements.map((item) => ({
          device: item.device,
          region: item.region,
          layout: item.layout,
        })),
      },
      copies: [held.row.widget_id],
    };
  }

  const held = await readWidget(ctx.options.log, input.widget ?? '');

  if (!held) {
    return refuseWidget('MISSING', 'Choose a widget or instance from widget.list.');
  }

  const widget = held.row.widget_id;
  const limit = input.limit ?? 20;
  const revision = input.revision ?? held.row.draft;
  const snapshot = { project: widget, revision };
  const copies = [widget];

  if (input.history === true) {
    const revisions = await ctx.projects.history(widget, offset, limit + 1);

    return {
      result: {
        widget,
        history: revisions.slice(0, limit),
        ...buildNext(offset, limit, revisions.length),
      },
      copies,
    };
  }

  const draft = await readDraft(ctx.projects, snapshot);

  if ('refusalCode' in draft) {
    return draft;
  }

  if (input.path !== undefined) {
    const file = draft.files.get(input.path);

    if (!file) {
      return refuseWidget('MISSING_FILE', `Missing file ${input.path}.`);
    }

    const text = isWidgetText(file.mediaType);

    const body = text
      ? new TextDecoder().decode(file.bytes)
      : Buffer.from(file.bytes).toString('base64');

    const size = (input.limit ?? 16) * 1024;

    return {
      result: {
        widget,
        revision,
        path: input.path,
        mediaType: file.mediaType,
        encoding: text ? 'text' : 'base64',
        body: body.slice(offset, offset + size),
        ...buildNext(offset, size, body.length - offset),
      },
      copies,
    };
  }

  const entries = draft.entries.slice(offset, offset + limit);
  const manifest = schema.json().parse(draft.manifest);

  return {
    result: {
      widget,
      revision,
      draft: held.row.draft,
      published: held.row.published,
      retired: held.row.retired === 1,
      manifest,
      files: entries.map((item) => ({
        file: item.file,
        path: item.path,
        mediaType: item.mediaType,
        size: item.size,
      })),
      ...buildNext(offset, limit, draft.entries.length - offset),
    },
    copies,
  };
}

export async function listWidgets(ctx: WidgetContext, input: List): Promise<WidgetResult> {
  const db = ctx.options.log.writer.db.$extendTables<WidgetTables>();
  const limit = input.limit ?? 20;
  const offset = input.offset ?? 0;
  const log = ctx.options.log;

  if (input.widget !== undefined) {
    const held = await readWidget(log, input.widget);

    if (!held) {
      return refuseWidget('MISSING', 'Unknown widget.');
    }

    const rows = await db
      .selectFrom('widget_instances')
      .select('instance_id')
      .where('widget_id', '=', held.row.widget_id)
      .orderBy('instance_id')
      .offset(offset)
      .limit(limit + 1)
      .execute();

    const instances: JSONValue[] = [];

    for (const row of rows.slice(0, limit)) {
      const instance = await readInstance(log, row.instance_id);

      if (!instance) {
        continue;
      }

      const placements = await readWidgetReferences(
        log.writer.db,
        row.instance_id,
        log.writer.clock.now(),
      );

      instances.push({
        instance: row.instance_id,
        name: instance.state.name,
        retired: instance.row.retired === 1,
        placements: placements.map((item) => ({
          device: item.device,
          region: item.region,
          layout: item.layout,
        })),
      });
    }

    return {
      result: { instances, ...buildNext(offset, limit, rows.length) },
      copies: [held.row.widget_id],
    };
  }

  const rows = await db
    .selectFrom('device_widgets')
    .select('widget_id')
    .orderBy('widget_id')
    .offset(offset)
    .limit(limit + 1)
    .execute();

  const widgets: JSONValue[] = [];
  const copies: string[] = [];

  for (const row of rows.slice(0, limit)) {
    const widget = await readWidget(log, row.widget_id);

    if (!widget) {
      continue;
    }

    widgets.push({
      widget: row.widget_id,
      name: widget.name,
      draft: widget.row.draft,
      published: widget.row.published,
      retired: widget.row.retired === 1,
    });

    copies.push(row.widget_id);
  }

  return { result: { widgets, ...buildNext(offset, limit, rows.length) }, copies };
}

function buildNext(offset: number, limit: number, remaining: number) {
  return remaining > limit ? { next: offset + limit } : {};
}
