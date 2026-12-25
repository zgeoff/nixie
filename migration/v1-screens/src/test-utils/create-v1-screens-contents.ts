import { buildV1Record, createV1Key } from '@heynixie/v1-import/test-utils';
import { V1_SCREENS_TABLES } from './constants.ts';
import type { FixturePackage } from './write-v1-package.ts';

interface FixtureRevision {
  readonly revision: string;
  readonly manifest: Readonly<Record<string, unknown>>;

  // each file's text, by its path
  readonly files: Readonly<Record<string, string>>;
}

export interface V1ScreensFixture {
  readonly widget: {
    readonly widgetID: string;
    readonly revisions: readonly FixtureRevision[];
    readonly published: string | null;
  };
  readonly instance: {
    readonly instanceID: string;
    readonly name: string;
    readonly inputs: Readonly<Record<string, unknown>>;
  };

  // a screen whose one region shows the instance, with a layout saved under a name
  readonly device: { readonly deviceID: string; readonly name: string; readonly savedAs: string };
  readonly added: FixturePackage;
  readonly deploymentKeyText: string;

  // the first free sequence for its records
  readonly fromSequence: number;
}

const KEY_ID = 'd1ce0000-0000-4000-8000-000000000001';

// The records, the key and the tables of one widget on one of v1's screens, sealed as v1 sealed them.
export async function createV1ScreensContents(fixture: V1ScreensFixture) {
  const key = await createV1Key(fixture.deploymentKeyText);

  const seal = async (additionalData: string, plain: string): Promise<string> => {
    const sealed = await key.seal(additionalData, plain);

    return `x'${sealed.toHex()}'`;
  };

  const widget = fixture.widget;
  const instance = fixture.instance;
  const device = fixture.device;
  const sql: string[] = [...V1_SCREENS_TABLES];
  const [first] = widget.revisions;
  const newest = widget.revisions.at(-1) ?? first;

  sql.push(
    `insert into projects values ('${widget.widgetID}', 'widgets', '${KEY_ID}', '${newest?.revision ?? ''}', 'active')`,
  );

  for (const [index, revision] of widget.revisions.entries()) {
    const files = Object.entries({
      ...revision.files,
      'widget.json': JSON.stringify(revision.manifest),
    });

    const listed: Record<string, unknown>[] = [];

    for (const [path, text] of files) {
      const blob = crypto.randomUUID();

      const sealed = await seal(`${blob}#1`, text);

      listed.push({
        path,
        file: `f${blob.slice(0, 6)}`,
        size: text.length,
        mediaType: path.endsWith('.json') ? 'application/json' : 'text/html',
        blob,
        digest: `digest-${blob}`,
      });

      sql.push(
        `insert into project_blobs values ('${blob}', ${sealed})`,
        `insert into project_versions values ('${blob}', '${widget.widgetID}', 'digest-${blob}', ${String(text.length)})`,
      );
    }

    const manifest = await seal(
      `${revision.revision}#0`,
      JSON.stringify({ name: 'widget', salt: 's', fingerprint: 'f', files: listed }),
    );

    sql.push(
      `insert into project_revisions values ('${revision.revision}', '${widget.widgetID}', 'operation-${String(index)}', ${String(fixture.fromSequence + index)}, ${manifest})`,
    );
  }

  const layoutSequence = fixture.fromSequence + widget.revisions.length;
  const shownSequence = layoutSequence + 1;
  const callSequence = layoutSequence + 2;
  const addedSequence = layoutSequence + 3;
  const added = fixture.added;
  const [packageName, packageVersion] = added.spec.split('@');

  const packageBytes = Object.values(added.files).reduce(
    (sum, text) => sum + new TextEncoder().encode(text).byteLength,
    0,
  );

  const name = await seal('name#2', JSON.stringify(newest?.manifest['name']));

  const state = await seal(
    `${instance.instanceID}#2`,
    JSON.stringify({ name: instance.name, inputs: instance.inputs }),
  );

  const published = widget.published === null ? 'null' : `'${widget.published}'`;

  sql.push(
    `insert into device_widgets values ('${widget.widgetID}', '${newest?.revision ?? ''}', ${published}, ${name}, null, null, 0)`,
    `insert into widget_instances values ('${instance.instanceID}', '${widget.widgetID}', ${state}, 0)`,
    `insert into project_copies values ('${widget.widgetID}', ${String(callSequence)})`,
    `insert into devices values ('${device.deviceID}', 'identity-1', '${device.name}', '{}', null, null, 1, 'screen')`,
    `insert into device_layouts values ('${device.deviceID}', ${String(layoutSequence)}, 1000)`,
    `insert into device_regions values ('${device.deviceID}', 'main', ${String(shownSequence)})`,
    `insert into device_saved_layouts values ('${crypto.randomUUID()}', '${device.deviceID}', '${device.savedAs}', ${String(layoutSequence)}, '${JSON.stringify([{ region: 'main', shownSequence }])}', 1000)`,
    `insert into device_packages values ('${added.spec}', '${packageName ?? ''}', '${packageVersion ?? ''}', 'sha512-x', ${String(packageBytes)}, 'someone', '${JSON.stringify(Object.keys(added.files))}', ${String(addedSequence)})`,
  );

  return {
    keys: [{ keyID: KEY_ID, wrapped: key.wrapped }],
    sql,
    records: [
      ...widget.revisions.map((revision, index) =>
        buildV1Record({
          sequence: fixture.fromSequence + index,
          kind: 'project.committed',
          thread: null,
          payload: JSON.stringify({ project: widget.widgetID, revision: revision.revision }),
        }),
      ),
      buildV1Record({
        sequence: layoutSequence,
        kind: 'device.layout_set',
        thread: null,
        payload: JSON.stringify({
          device: device.deviceID,
          layoutID: 'layoutold1',
          layout: {
            columns: ['1fr'],
            rows: ['1fr'],
            regions: [
              { name: 'main', column: 1, row: 1, columnSpan: 1, rowSpan: 1, background: null },
            ],
          },
        }),
      }),
      buildV1Record({
        sequence: shownSequence,
        kind: 'device.region_shown',
        thread: null,
        payload: JSON.stringify({
          device: device.deviceID,
          region: 'main',
          shownID: 'shownold01',
          instance: instance.instanceID,
          contentKind: 'html',
          until: null,
          onEnd: 'blank',
          previous: null,
          call: null,
        }),
      }),
      buildV1Record({ sequence: callSequence, kind: 'tool_result', thread: 'conversation' }),
      buildV1Record({
        sequence: addedSequence,
        kind: 'device.package_added',
        thread: null,
        payload: JSON.stringify({
          name: packageName,
          version: packageVersion,
          integrity: 'sha512-x',
          size: packageBytes,
          publisher: 'someone',
        }),
      }),
    ],
  };
}
