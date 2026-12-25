import type { V1Source } from '@heynixie/v1-import/extension';
import { z } from 'zod';
import { V1_SCREEN_TABLES } from './constants.ts';
import type { V1Layout, V1Record, V1ScreensSource, V1Widget } from './types.ts';

const deviceRow = z.object({ device_id: z.string(), name: z.string() });
const packageRow = z.object({ package_id: z.string() });
const bytes = z.instanceof(Uint8Array);
const blobRow = z.object({ blob_id: z.string(), sealed: bytes });
const countRow = z.object({ count: z.int() });

// Reads the tables of v1's screens and widgets. It throws for a source that lacks one, or that holds a
// row of another shape.
export function readV1ScreensSource(source: V1Source): V1ScreensSource {
  const layouts = readLayouts(source);

  return {
    deviceNames: new Map(
      z
        .array(deviceRow)
        .parse(source.all('SELECT device_id, name FROM devices'))
        .map((row) => [row.device_id, row.name]),
    ),
    layouts,
    records: readRecords(source, layouts),
    packages: z
      .array(packageRow)
      .parse(source.all('SELECT package_id FROM device_packages ORDER BY added_sequence'))
      .map((row) => row.package_id),
    erasingProjects: countRow.parse(
      source.get("SELECT count(*) AS count FROM projects WHERE state = 'erasing'"),
    ).count,
    blobs: new Map(
      z
        .array(blobRow)
        .parse(source.all('SELECT blob_id, sealed FROM project_blobs'))
        .map((row) => [row.blob_id, row.sealed]),
    ),
    rowCounts: new Map(
      Object.keys(V1_SCREEN_TABLES).map((table) => [
        table,
        countRow.parse(source.get(`SELECT count(*) AS count FROM ${table}`)).count,
      ]),
    ),
    widgets: readWidgets(source),
  };
}

const layoutRow = z.object({
  device_id: z.string(),
  layout_sequence: z.int(),
  updated_at: z.int(),
});

const regionRow = z.object({
  device_id: z.string(),
  region: z.string(),
  shown_sequence: z.int(),
});

const savedRegions = z.array(z.object({ region: z.string(), shownSequence: z.int() }));

const savedRow = z.object({
  saved_id: z.string(),
  device_id: z.string(),
  name: z.string(),
  layout_sequence: z.int(),
  regions: z.string().transform((text) => savedRegions.parse(JSON.parse(text))),
  saved_at: z.int(),
});

function readLayouts(source: V1Source): V1Layout[] {
  const regions = z
    .array(regionRow)
    .parse(source.all('SELECT * FROM device_regions ORDER BY device_id, region'));

  const shown = z
    .array(layoutRow)
    .parse(source.all('SELECT * FROM device_layouts ORDER BY device_id'))
    .map((row) => ({
      deviceID: row.device_id,
      saved: null,
      atMs: row.updated_at,
      sequence: row.layout_sequence,
      regions: regions
        .filter((region) => region.device_id === row.device_id)
        .map((region) => ({ region: region.region, sequence: region.shown_sequence })),
    }));

  const saved = z
    .array(savedRow)
    .parse(source.all('SELECT * FROM device_saved_layouts ORDER BY device_id, name'))
    .map((row) => ({
      deviceID: row.device_id,
      saved: { savedID: row.saved_id, name: row.name },
      atMs: row.saved_at,
      sequence: row.layout_sequence,
      regions: row.regions.map((region) => ({
        region: region.region,
        sequence: region.shownSequence,
      })),
    }));

  return [...saved, ...shown];
}

const recordRow = z.object({ sequence: z.int(), payload: z.string() });

function readRecords(source: V1Source, layouts: readonly V1Layout[]): Map<number, V1Record> {
  const sequences = new Set(
    layouts.flatMap((layout) => [
      layout.sequence,
      ...layout.regions.map((region) => region.sequence),
    ]),
  );

  const records = new Map<number, V1Record>();

  for (const sequence of sequences) {
    const row = source.get('SELECT sequence, payload FROM records WHERE sequence = ?', sequence);
    const parsed = row === null || row === undefined ? null : recordRow.parse(row);

    if (parsed !== null) {
      records.set(sequence, { payload: JSON.parse(parsed.payload) });
    }
  }

  return records;
}

const flag = z.union([z.literal(0), z.literal(1)]).transform((value) => value === 1);

const widgetRow = z.object({
  widget_id: z.string(),
  key_id: z.string(),
  published: z.string().nullable(),
  retired: flag,
});

const revisionRow = z.object({
  revision: z.string(),
  project_id: z.string(),
  recorded_at: z.int(),
  manifest: bytes,
});

const instanceRow = z.object({
  instance_id: z.string(),
  widget_id: z.string(),
  state: bytes,
  retired: flag,
});

function readWidgets(source: V1Source): V1Widget[] {
  const revisions = z
    .array(revisionRow)
    .parse(
      source.all(
        'SELECT r.revision, r.project_id, s.recorded_at, r.manifest FROM project_revisions r JOIN records s ON s.sequence = r.sequence ORDER BY r.sequence',
      ),
    );

  const instances = z
    .array(instanceRow)
    .parse(source.all('SELECT * FROM widget_instances ORDER BY instance_id'));

  return z
    .array(widgetRow)
    .parse(
      source.all(
        'SELECT w.widget_id, p.key_id, w.published, w.retired FROM device_widgets w JOIN projects p ON p.project_id = w.widget_id ORDER BY w.widget_id',
      ),
    )
    .map((row) => ({
      widgetID: row.widget_id,
      keyID: row.key_id,
      publishedRevision: row.published,
      isRetired: row.retired,
      revisions: revisions
        .filter((revision) => revision.project_id === row.widget_id)
        .map((revision) => ({
          revision: revision.revision,
          atMs: revision.recorded_at,
          manifest: revision.manifest,
        })),
      instances: instances
        .filter((instance) => instance.widget_id === row.widget_id)
        .map((instance) => ({
          instanceID: instance.instance_id,
          state: instance.state,
          isRetired: instance.retired,
        })),
    }));
}
