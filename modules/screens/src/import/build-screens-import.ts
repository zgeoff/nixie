import type { ImportRecord } from '@heynixie/events/import';
import { buildFileImport } from '@heynixie/files/import';
import { buildPackageBundle } from '@heynixie/screen-page';
import { buildImportRecords } from '@heynixie/versions/import';
import type { ImportedVersion } from '@heynixie/versions/import';
import invariant from 'tiny-invariant';
import {
  INSTANCE_KINDS,
  INSTANCE_TYPE,
  PACKAGE_KIND,
  PACKAGE_TYPE,
  WIDGET_TYPE,
} from '../constants.ts';
import type { AddedFile } from '../events/constants.ts';
import { buildPackageDigest } from '../packages/build-package-digest.ts';
import type { WidgetBody } from '../widgets/constants.ts';
import { createWidgetVersions } from '../widgets/create-widget-versions.ts';
import type {
  ImportedContent,
  ImportedInstance,
  ImportedPackage,
  ImportedRevision,
  ImportedWidget,
  ScreensImport,
  ScreensImportEvents,
  ScreensImportIDs,
} from './types.ts';

// The events that hold the packages, and the widgets with their files and instances. No widget comes in
// published, so a page reaches nothing until a publish passes the rules.
export function buildScreensImport(
  plan: ScreensImport,
  ids: ScreensImportIDs,
): ScreensImportEvents {
  const contents: ImportedContent[] = [];
  const records: ImportRecord[] = [];

  for (const added of plan.packages) {
    records.push(...buildPackageRecords(plan.actorID, added, ids, contents));
  }

  for (const widget of plan.widgets) {
    records.push(...buildWidgetRecords(plan, widget, ids, contents));
  }

  return { records, contents };
}

function buildPackageRecords(
  actorID: string,
  added: ImportedPackage,
  ids: ScreensImportIDs,
  contents: ImportedContent[],
): ImportRecord[] {
  const spec = `${added.name}@${added.version}`;
  const subject = { type: PACKAGE_TYPE, id: added.packageID } as const;
  const bundle = buildPackageBundle(added.files);

  const file = buildFileImport(
    {
      fileID: added.fileID,
      shortID: ids.newShortID('file'),
      name: spec,
      mediaType: 'application/octet-stream',
      content: bundle,
      feature: 'screens',
      threadIDs: [],
      isListed: false,
      atMs: added.atMs,
      actorID,
      references: [{ role: 'copies', target: subject }],
    },
    ids.newID,
  );

  contents.push({ fileID: added.fileID, bytes: bundle, sealed: file.sealed });

  const kept: ImportRecord = {
    eventID: ids.newID(),
    atMs: added.atMs,
    actorID,
    kind: PACKAGE_KIND,
    subject,
    shortID: ids.newShortID('package'),
    clear: {
      fileID: added.fileID,
      digest: buildPackageDigest(spec),
      bytes: added.files.reduce((sum, one) => sum + one.bytes.byteLength, 0),
      sha512: added.integrity,
      paths: added.files.map((one) => one.path).toSorted(),
    },
    content: {
      kind: 'present',
      payload: { name: added.name, version: added.version, publisher: added.publisher },
    },
  };

  return [...file.records, kept];
}

const versions = createWidgetVersions();

function buildWidgetRecords(
  plan: ScreensImport,
  widget: ImportedWidget,
  ids: ScreensImportIDs,
  contents: ImportedContent[],
): ImportRecord[] {
  const stamp = { atMs: plan.endedAtMs, actorID: plan.actorID };

  const held = new Set<string>();

  const files: ImportRecord[] = [];

  const toVersion = (revision: ImportedRevision): ImportedVersion<WidgetBody> => {
    const eventID = ids.newID();

    if (revision.body === null) {
      return {
        eventID,
        atMs: revision.atMs,
        actorID: plan.actorID,
        content: { kind: 'erased', erasedAtMs: null },
      };
    }

    const added: AddedFile[] = [];
    const placed: WidgetBody['files'] = [];

    for (const file of revision.body.files) {
      const content = widget.contents.get(file.fileID);

      invariant(content !== undefined, `the plan holds the bytes of ${file.fileID}`);

      const bytes = content.byteLength;

      // The ID stands for the digest, which only nixie's own key can make.
      placed.push({ ...file, bytes, digest: file.fileID, originalID: null });

      if (!held.has(file.fileID)) {
        const saved = buildFileImport(
          {
            fileID: file.fileID,
            shortID: ids.newShortID('file'),
            name: file.path.split('/').at(-1) ?? file.path,
            mediaType: file.mediaType,
            content,
            feature: 'screens',
            threadIDs: [],
            isListed: false,
            atMs: revision.atMs,
            actorID: plan.actorID,
            references: [{ role: 'copies', target: { type: WIDGET_TYPE, id: widget.widgetID } }],
          },
          ids.newID,
        );

        held.add(file.fileID);
        added.push({ fileID: file.fileID, digest: file.fileID, bytes, isPhoto: false });
        contents.push({ fileID: file.fileID, bytes: content, sealed: saved.sealed });
        files.push(...saved.records);
      }
    }

    return {
      eventID,
      atMs: revision.atMs,
      actorID: plan.actorID,
      content: {
        kind: 'present',
        body: {
          name: revision.body.name,
          manifest: revision.body.manifest,
          files: placed,
          images: [],
        },
      },
      clear: { added },
    };
  };

  const [first, ...later] = widget.revisions;

  const built = buildImportRecords(versions, {
    itemID: widget.widgetID,
    shortID: widget.widgetID,
    firstVersion: 1,
    versions: [toVersion(first), ...later.map((revision) => toVersion(revision))],
    flags: [],
    retired: widget.isRetired ? { ...stamp, eventID: ids.newID() } : null,
  });

  invariant(built.kind === 'records', () => `the widget ${widget.widgetID} can't come in`);

  return [
    ...built.records,
    ...files,
    ...widget.instances.flatMap((instance) => buildInstanceRecords(stamp, widget, instance, ids)),
  ];
}

function buildInstanceRecords(
  stamp: Pick<ImportRecord, 'atMs' | 'actorID'>,
  widget: ImportedWidget,
  instance: ImportedInstance,
  ids: ScreensImportIDs,
): ImportRecord[] {
  const subject = { type: INSTANCE_TYPE, id: instance.instanceID } as const;
  const clear = { widgetID: widget.widgetID };

  const changed: ImportRecord = {
    ...stamp,
    eventID: ids.newID(),
    kind: INSTANCE_KINDS.changed,
    subject,
    shortID: instance.instanceID,
    references: [{ role: 'copies', target: { type: WIDGET_TYPE, id: widget.widgetID } }],
    clear,
    content: { kind: 'present', payload: { name: instance.name, inputs: instance.inputs } },
  };

  const retired: ImportRecord = {
    ...stamp,
    eventID: ids.newID(),
    kind: INSTANCE_KINDS.retired,
    subject,
    clear,
    content: { kind: 'present', payload: {} },
  };

  return instance.isRetired ? [changed, retired] : [changed];
}
