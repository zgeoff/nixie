import type { ImportRecord } from '@heynixie/events/import';
import { buildFileImport } from '@heynixie/files/import';
import { buildImportRecords } from '@heynixie/versions/import';
import type { ImportedVersion } from '@heynixie/versions/import';
import invariant from 'tiny-invariant';
import {
  INSTANCE_KINDS,
  INSTANCE_TYPE,
  LAYOUT_KINDS,
  LAYOUT_TYPE,
  SCREEN_KINDS,
  SCREEN_TYPE,
  WIDGET_TYPE,
} from '../constants.ts';
import type { AddedFile } from '../events/constants.ts';
import type { WidgetBody } from '../widgets/constants.ts';
import { createWidgetVersions } from '../widgets/create-widget-versions.ts';
import type {
  ImportedContent,
  ImportedInstance,
  ImportedRevision,
  ImportedScreen,
  ImportedWidget,
  ScreensImport,
  ScreensImportEvents,
  ScreensImportIDs,
} from './types.ts';

// The events that hold the widgets, their files and instances, and each screen's saved layouts. No
// widget comes in published, so a page reaches nothing until a publish passes the rules.
export function buildScreensImport(
  plan: ScreensImport,
  ids: ScreensImportIDs,
): ScreensImportEvents {
  const contents: ImportedContent[] = [];
  const records: ImportRecord[] = [];

  for (const widget of plan.widgets) {
    records.push(...buildWidgetRecords(plan, widget, ids, contents));
  }

  for (const screen of plan.screens) {
    records.push(...buildScreenRecords(plan, screen, ids));
  }

  return { records, contents };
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
            atMs: revision.atMs,
            actorID: plan.actorID,
            references: [{ role: 'copies', target: { type: WIDGET_TYPE, id: widget.widgetID } }],
          },
          ids.newID,
        );

        held.add(file.fileID);
        added.push({ fileID: file.fileID, digest: file.fileID, bytes, isPhoto: false });
        contents.push({ fileID: file.fileID, sealed: saved.sealed });
        files.push(...toUnlisted(saved.records));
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

// No list of files names a widget's own.
function toUnlisted(records: readonly ImportRecord[]): ImportRecord[] {
  const unlisted: ImportRecord[] = [];

  for (const record of records) {
    const clear = record.shortID === undefined ? {} : { isListed: false };

    unlisted.push({ ...record, clear: { ...record.clear, ...clear } });
  }

  return unlisted;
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

// The screen has no session to sign in with, so nixie lists it as signed out, with its layouts.
function buildScreenRecords(
  plan: ScreensImport,
  screen: ImportedScreen,
  ids: ScreensImportIDs,
): ImportRecord[] {
  const subject = { type: SCREEN_TYPE, id: screen.screenID } as const;
  const actorID = plan.actorID;

  const connected: ImportRecord = {
    eventID: ids.newID(),
    atMs: screen.atMs,
    actorID,
    kind: SCREEN_KINDS.connected,
    subject,
    shortID: ids.newShortID('screen'),
    clear: { sessionID: screen.screenID, isWall: true },
    content: { kind: 'present', payload: {} },
  };

  const disconnected: ImportRecord = {
    eventID: ids.newID(),
    atMs: screen.atMs,
    actorID,
    kind: SCREEN_KINDS.disconnected,
    subject,
    content: { kind: 'present', payload: {} },
  };

  const layouts = screen.layouts.map((layout): ImportRecord => ({
    eventID: ids.newID(),
    atMs: layout.savedAtMs,
    actorID,
    kind: LAYOUT_KINDS.saved,
    subject: { type: LAYOUT_TYPE, id: layout.layoutID },
    shortID: ids.newShortID('layout'),
    clear: { screenID: screen.screenID, regions: layout.regions.map((region) => ({ ...region })) },
    content: {
      kind: 'present',
      payload: {
        name: layout.name,
        grid: {
          columns: [...layout.grid.columns],
          rows: [...layout.grid.rows],
          regions: layout.grid.regions.map((region) => ({ ...region })),
        },
      },
    },
  }));

  return [connected, disconnected, ...layouts];
}
