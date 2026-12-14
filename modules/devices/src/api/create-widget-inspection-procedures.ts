// oxlint-disable new-cap -- oRPC names typed errors in capitals
import { apiImplementer, requireCaller } from '@heynixie/api';
import type { APIContext } from '@heynixie/api';
import type { ContractInputs } from '@heynixie/contract';
import type { Projects } from '@heynixie/projects';
import { readDevices } from '../device/read-devices';
import { readWidgetReferences } from '../layout/read-widget-references';
import { isWidgetText } from '../widget/read/is-widget-text';
import { readDraftIndex } from '../widget/read/read-draft';
import { readInstance } from '../widget/read/read-instance';
import { readNamedWidget } from '../widget/read/read-widget';
import type { WidgetTables } from '../widget/types';

export function createWidgetInspectionProcedures(
  context: APIContext,
  readProjects: () => Projects | null,
) {
  const db = context.log.writer.db.$extendTables<WidgetTables>();
  const active = () => db.selectFrom('device_widgets').where('retired', '=', 0);

  const requireFull = async (sessionToken: string | undefined, unauthorized: () => Error) => {
    const caller = await requireCaller(context, sessionToken, unauthorized);

    if (caller.scope !== 'full') {
      throw unauthorized();
    }
  };

  const readIndex = async (input: ContractInputs['devices']['readWidget']) => {
    const row = await active()
      .select(['draft', 'published'])
      .where('widget_id', '=', input.widget)
      .executeTakeFirst();

    const projects = readProjects()?.forScope('widgets');

    if (!row || !projects) {
      return null;
    }

    const revision = input.revision ?? row.published ?? row.draft;

    if (revision !== row.draft && revision !== row.published) {
      return null;
    }

    const snapshot = { project: input.widget, revision };

    const index = await readDraftIndex(projects, snapshot);

    if ('refusalCode' in index) {
      return null;
    }

    return { row, snapshot, projects, index };
  };

  return {
    listWidgets: apiImplementer.devices.listWidgets.handler(async (options) => {
      await requireFull(options.context.sessionToken, options.errors.UNAUTHORIZED);

      const rows = await active().select(['name', 'widget_id']).orderBy('widget_id').execute();

      const widgets = [];

      for (const row of rows) {
        const held = await readNamedWidget(context.log, row);

        if (held) {
          widgets.push({ widget: row.widget_id, name: held.name });
        }
      }

      return { widgets };
    }),
    readWidget: apiImplementer.devices.readWidget.handler(async (options) => {
      await requireFull(options.context.sessionToken, options.errors.UNAUTHORIZED);

      const found = await readIndex(options.input);

      if (!found) {
        throw options.errors.STALE();
      }

      const widget = options.input.widget;

      const rows = await db
        .selectFrom('widget_instances')
        .select('instance_id')
        .where('widget_id', '=', widget)
        .where('retired', '=', 0)
        .orderBy('instance_id')
        .execute();

      const devices = await readDevices(context.log.writer.db);

      const names = new Map(devices.map((device) => [device.deviceID, device.name]));

      const nowMs = context.clock.now();
      const instances = [];

      for (const row of rows) {
        const held = await readInstance(context.log, row.instance_id);

        if (!held || held.row.retired === 1) {
          continue;
        }

        const placements = await readWidgetReferences(
          context.log.writer.db,
          row.instance_id,
          nowMs,
        );

        instances.push({
          instance: row.instance_id,
          ...held.state,
          placements: placements.map((placement) => ({
            region: placement.region,
            layout: placement.layout,
            device: names.get(placement.device) ?? placement.device,
          })),
        });
      }

      return {
        widget,
        name: found.index.manifest.name,
        description: found.index.manifest.description ?? null,
        ...found.row,
        revision: found.snapshot.revision,
        files: found.index.entries.map((entry) => ({
          path: entry.path,
          mediaType: entry.mediaType,
          size: entry.size,
          text: isWidgetText(entry.mediaType),
        })),
        instances,
      };
    }),
    readWidgetSource: apiImplementer.devices.readWidgetSource.handler(async (options) => {
      await requireFull(options.context.sessionToken, options.errors.UNAUTHORIZED);

      const found = await readIndex(options.input);

      const entry = found?.index.entries.find((item) => item.path === options.input.path);

      if (!found || !entry || !isWidgetText(entry.mediaType)) {
        throw options.errors.STALE();
      }

      const bytes = await found.projects.read(found.snapshot, { file: entry.file });

      if ('error' in bytes) {
        throw options.errors.STALE();
      }

      return { body: new TextDecoder().decode(bytes) };
    }),
  };
}
