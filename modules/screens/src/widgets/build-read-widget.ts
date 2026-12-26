import { done, field, invalid, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { INSTANCE_TYPE, READ_IMPACT, SCREEN_TYPE, WIDGET_TYPE } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { buildInputKey } from '../instances/build-input-key.ts';
import { readPlacements } from '../instances/read-placements.ts';
import { instanceIDField, refusals, widgetIDField } from '../operations/constants.ts';
import { describeScreensRefusal } from '../operations/describe-screens-refusal.ts';
import { readProjectFile } from '../project/read-project-file.ts';
import { readInstances } from '../state/read-instances.ts';
import type { ScreensParts } from '../types.ts';
import { widgetManifest } from './constants.ts';
import { readRevision } from './read-revision.ts';

const input = z.strictObject({
  widgetID: widgetIDField.optional(),
  revision: z.int().min(1).describe('An older revision. The newest when left out.').optional(),
  path: z.string().max(230).describe('One file, such as index.html, to read its text.').optional(),
  history: z.literal(true).describe('true lists every revision instead.').optional(),
  instanceID: instanceIDField
    .describe('An instance, in place of a widget, for its open pages and their errors.')
    .optional(),
});

const listedFile = z.object({ path: z.string(), mediaType: z.string(), bytes: z.int() });

const filesRead = z.object({
  kind: z.literal('files'),
  name: field.modelText(),
  revision: z.int(),
  manifest: widgetManifest,
  files: z.array(listedFile),
});

// Both texts are null for a file that holds none, such as a picture.
const fileRead = z.object({
  kind: z.literal('file'),
  path: z.string(),
  revision: z.int(),

  // what the assistant wrote
  text: field.modelText().nullable(),

  // the text of a file that was copied in, whose words may be anybody's
  copiedText: field.outsideText().nullable(),
});

const historyEntry = z.object({ revision: z.int(), atMs: field.time(), isPublished: z.boolean() });
const historyRead = z.object({ kind: z.literal('history'), revisions: z.array(historyEntry) });

// The inputs are those that the page last received. nixie may not know them or the revision yet.
const openPage = z.object({
  screenID: field.id(SCREEN_TYPE),
  region: z.string(),
  reportedAtMs: field.time(),
  isCurrent: z.boolean(),
  revision: z.int().nullable(),
  inputs: z.json(),
  handlers: z.array(z.string()),
});

const pageError = z.object({
  screenID: field.id(SCREEN_TYPE),
  region: z.string(),
  atMs: field.time(),
  message: field.outsideText(),
});

const instanceRead = z.object({
  kind: z.literal('instance'),
  name: field.modelText(),
  inputs: z.record(z.string(), z.json()),
  pages: z.array(openPage),
  errors: z.array(pageError),
});

const outputSchema = z.discriminatedUnion('kind', [filesRead, fileRead, historyRead, instanceRead]);

export function buildReadWidget(kit: ScreensKit, parts: ScreensParts) {
  return kit.operation({
    description:
      'Reads a widget. Give a widgetID for its manifest and its list of files, with path for the text of one, or with history for its revisions. Give an instanceID for its inputs, its open pages and the last errors of its published revision. Each open page has its screen, its region, its revision, the inputs that it last received, its handlers and the time when it last reported. Each error has its screen, its region and its time. A revision of null, or null in place of the inputs, means that nixie does not know them yet. Use it before screens_edit_widget, which needs the newest revision, and after a publish, to see whether the page works.',
    input,
    output: outputSchema,
    refusal: refusals.missing,
    describeRefusal: describeScreensRefusal,
    check: (given) =>
      (given.widgetID === undefined) === (given.instanceID === undefined)
        ? invalid([], 'give widgetID or instanceID, and not both')
        : undefined,
    impact: (given) => ({
      ...READ_IMPACT,
      uses: [
        ...(given.widgetID === undefined ? [] : [{ type: WIDGET_TYPE, id: given.widgetID }]),
        ...(given.instanceID === undefined ? [] : [{ type: INSTANCE_TYPE, id: given.instanceID }]),
      ],
    }),
    describe: () => ({ sentence: 'Read a widget', fields: [] }),
    prepare: async (given, context) => {
      const widgetID = given.widgetID;
      const path = given.path;

      if (widgetID === undefined || path === undefined) {
        return null;
      }

      const found = await context.read((tx) =>
        readRevision(tx, parts.versions, widgetID, given.revision),
      );

      if (found === null) {
        return null;
      }

      const read = await readProjectFile(context, parts, {
        widgetID,
        revision: found.revision,
        path,
      });

      if (read.kind !== 'read') {
        return null;
      }

      const file = found.body.files.find((one) => one.path === path);
      const text = parseText(read.bytes);

      return (file?.originalID ?? null) === null
        ? { revision: found.revision, text, copiedText: null }
        : { revision: found.revision, text: null, copiedText: text };
    },
    apply: async (tx, given, file) => {
      if (given.instanceID !== undefined) {
        const [instance] = await readInstances(tx, { instanceIDs: [given.instanceID] });

        if (instance === undefined) {
          return refuse({ kind: 'missing' });
        }

        const inputKey = buildInputKey(instance.inputs);

        const placements = await readPlacements(tx, instance.instanceID);

        return done({
          kind: 'instance',
          name: instance.name,
          inputs: instance.inputs,
          pages: placements.flatMap((placed) =>
            parts.live.listViews(placed.shownID, tx.nowMs).map((view) => ({
              screenID: field.id(SCREEN_TYPE).parse(placed.screenID),
              region: placed.region,
              reportedAtMs: view.atMs,
              isCurrent: view.inputKey === inputKey,
              revision: view.revision,
              inputs: view.inputs,
              handlers: view.handlers,
            })),
          ),
          errors: placements.flatMap((placed) =>
            parts.live
              .listErrors({ shownID: placed.shownID, revision: instance.revision })
              .map((error) => ({
                screenID: field.id(SCREEN_TYPE).parse(placed.screenID),
                region: placed.region,
                atMs: error.atMs,
                message: error.message,
              })),
          ),
        } as const);
      }

      const widgetID = given.widgetID ?? '';

      const found = await readRevision(tx, parts.versions, widgetID, given.revision);

      if (found === null) {
        return refuse({ kind: 'missing' });
      }

      if (given.history === true) {
        const history = await parts.versions.history(tx, { type: WIDGET_TYPE, id: widgetID });

        const published = await tx.db
          .selectFrom('screens_widgets')
          .select('revision')
          .where('widget_id', '=', widgetID)
          .executeTakeFirst();

        return done({
          kind: 'history',
          revisions: history.map((entry) => ({
            revision: entry.version,
            atMs: entry.atMs,
            isPublished: entry.version === published?.revision,
          })),
        } as const);
      }

      if (given.path !== undefined) {
        return file === null
          ? refuse({ kind: 'missing' })
          : done({ kind: 'file', path: given.path, ...file } as const);
      }

      return done({
        kind: 'files',
        name: found.body.name,
        revision: found.revision,
        manifest: found.body.manifest,
        files: found.body.files.map((one) => ({
          path: one.path,
          mediaType: one.mediaType,
          bytes: one.bytes,
        })),
      } as const);
    },
  });
}

function parseText(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}
