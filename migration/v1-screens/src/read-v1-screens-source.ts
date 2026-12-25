import type { V1Source } from '@heynixie/v1-import/extension';
import { z } from 'zod';
import { V1_SCREEN_TABLES } from './constants.ts';
import type { V1Package, V1ScreensSource, V1Widget } from './types.ts';

const screenRow = z.object({ name: z.string() });
const layoutRow = z.object({ name: z.string(), deviceName: z.string() });
const bytes = z.instanceof(Uint8Array);
const blobRow = z.object({ blob_id: z.string(), sealed: bytes });
const countRow = z.object({ count: z.int() });

// Reads the tables of v1's screens and widgets. It throws for a source that lacks one, or that holds a
// row of another shape.
export function readV1ScreensSource(source: V1Source): V1ScreensSource {
  return {
    screenNames: z
      .array(screenRow)
      .parse(source.all("SELECT name FROM devices WHERE device_kind = 'screen' ORDER BY device_id"))
      .map((row) => row.name),
    savedLayouts: z
      .array(layoutRow)
      .parse(
        source.all(
          'SELECT s.name, coalesce(d.name, s.device_id) AS deviceName FROM device_saved_layouts s LEFT JOIN devices d ON d.device_id = s.device_id ORDER BY s.device_id, s.name',
        ),
      ),
    packages: readPackages(source),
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

const filePaths = z.array(z.string());

const packageRow = z.object({
  package_id: z.string(),
  integrity: z.string(),
  publisher: z.string(),
  unpacked_bytes: z.int(),
  files: z.string().transform((text) => filePaths.parse(JSON.parse(text))),
  recorded_at: z.int(),
});

function readPackages(source: V1Source): V1Package[] {
  return z
    .array(packageRow)
    .parse(
      source.all(
        'SELECT p.package_id, p.integrity, p.publisher, p.unpacked_bytes, p.files, r.recorded_at FROM device_packages p JOIN records r ON r.sequence = p.added_sequence ORDER BY p.added_sequence',
      ),
    )
    .map((row) => ({
      spec: row.package_id,
      integrity: row.integrity,
      publisher: row.publisher,
      bytes: row.unpacked_bytes,
      paths: row.files,
      atMs: row.recorded_at,
    }));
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
