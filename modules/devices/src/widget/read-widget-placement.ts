import { makeLogger } from '@heynixie/logger';
import type { ProjectStore } from '@heynixie/projects';
import { readProjectCodec } from '@heynixie/projects';
import { buildWidgetPage } from './read/build-widget-page';
import { readBundle } from './read/read-bundle';
import { readInstance } from './read/read-instance';
import { bundleSchema, instanceSchema } from './schema/manifest-schema';
import type { WidgetLog, WidgetTables } from './types';

export async function readWidgetPlacement(
  log: WidgetLog,
  instance: string,
  previewProjects?: ProjectStore,
) {
  try {
    const tables = log.writer.db.$extendTables<WidgetTables>();

    const definition = tables
      .selectFrom('widget_instances as i')
      .innerJoin('device_widgets as w', 'w.widget_id', 'i.widget_id')
      .select([
        'i.instance_id',
        'i.state',
        'w.widget_id',
        'w.published',
        'w.bundle',
        'w.call_sequence',
      ])
      .where('i.retired', '=', 0)
      .where('w.retired', '=', 0);

    const direct = await definition.where('i.instance_id', '=', instance).executeTakeFirst();

    const named = direct ? null : await readInstance(log, instance);

    const row = named
      ? await definition.where('i.instance_id', '=', named.row.instance_id).executeTakeFirst()
      : direct;

    if (!row?.bundle || row.published === null || row.call_sequence === null) {
      return null;
    }

    const codec = await readProjectCodec(log, 'widgets', row.widget_id);

    if (!codec) {
      makeLogger()(
        'widget.placement_unavailable',
        { widget: row.widget_id, revision: row.published, reason: 'missing_key' },
        'warn',
      );

      return null;
    }

    const snapshot = { project: row.widget_id, revision: row.published };

    const bundle = previewProjects
      ? await readBundle(previewProjects, snapshot)
      : await readLiveBundle(codec, row.bundle, row.published);

    if ('refusalCode' in bundle) {
      makeLogger()(
        'widget.placement_unavailable',
        { widget: row.widget_id, revision: row.published, reason: bundle.refusalCode },
        'warn',
      );

      return null;
    }

    const state = await codec.open(row.instance_id, row.state);

    const inputs = instanceSchema.parse(state).inputs;
    const content = buildWidgetPage(bundle, row.published, row.instance_id, inputs);

    if ('refusalCode' in content) {
      makeLogger()(
        'widget.placement_unavailable',
        { widget: row.widget_id, revision: row.published, reason: content.refusalCode },
        'warn',
      );

      return null;
    }

    return {
      widget: row.widget_id,
      instance: row.instance_id,
      revision: row.published,
      callSequence: row.call_sequence,
      content,
    };
  } catch (error) {
    makeLogger()(
      'widget.placement_unavailable',
      { reason: error instanceof Error ? error.name : 'unknown' },
      'warn',
    );

    return null;
  }
}

type Codec = NonNullable<Awaited<ReturnType<typeof readProjectCodec>>>;

async function readLiveBundle(codec: Codec, sealed: Uint8Array<ArrayBuffer>, revision: string) {
  const raw = await codec.open(`live:${revision}`, sealed);

  return bundleSchema.parse(raw);
}
