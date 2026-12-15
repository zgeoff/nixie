import {
  refreshMinutesRange,
  regionFetchesLimit,
  regionImagesLimit,
  regionPackagesLimit,
} from '@heynixie/contract';
import { wholeNumber } from '@heynixie/tools/definition';
import { z } from 'zod';

const id = z.string().min(1).max(128);
const path = z.string().min(1).max(230);
const widget = id.describe('The widget name or ID from widget.list, such as Tide board.');
const instance = id.describe('The instance name or ID from widget.list, such as Jetty.');
const revision = id.describe('The current draft revision from widget.read, such as b4nj8hq2tp.');

const selectedRevision = id
  .exactOptional()
  .describe('A revision ID from widget.read history, such as b4nj8hq2tp. Defaults to the draft.');

const name = id.describe('A unique widget name, such as Tide board.');

const source = z.strictObject({
  url: z
    .string()
    .min(1)
    .max(2000)
    .describe('The exact HTTPS URL, such as https://example.org/tide.json.'),
  refreshMinutes: wholeNumber()
    .min(refreshMinutesRange.min)
    .max(refreshMinutesRange.max)
    .exactOptional()
    .describe('Minutes between reads, such as 30. Omit to read once.'),
});

const metadataShape = {
  name,
  description: z
    .string()
    .max(2048)
    .exactOptional()
    .describe('An optional summary, such as Next high tide.'),
  entry: path.exactOptional().describe('The HTML entry path. Defaults to index.html.'),
  inputs: z
    .looseObject({})
    .exactOptional()
    .describe(
      'Input schema using type, properties, required, additionalProperties, items and enum.',
    ),
  events: z
    .record(z.string(), z.looseObject({}))
    .exactOptional()
    .describe('Event name to data schema. Omit to accept any event.'),
  packages: z
    .array(id)
    .max(regionPackagesLimit)
    .exactOptional()
    .describe('Approved packages as name@version.'),
  images: z
    .array(id)
    .max(regionImagesLimit)
    .exactOptional()
    .describe('Stored image IDs the page may load.'),
  sources: z
    .array(source)
    .max(regionFetchesLimit)
    .exactOptional()
    .describe('Public HTTPS URLs to read, with optional refreshMinutes.'),
};

export const manifestSchema = z.strictObject(metadataShape);
export const instanceSchema = z.strictObject({ name: id, inputs: z.record(z.string(), z.json()) });
const asset = z.object({ path, mediaType: z.string(), base64: z.string() });

export const bundleSchema = z.object({
  manifest: manifestSchema,
  html: z.string(),
  files: z.array(asset),
});

const fileFields = {
  body: z
    .string()
    .exactOptional()
    .describe('UTF-8 text such as <p>Tide</p>. Omit when copying a file.'),
  file: id
    .exactOptional()
    .describe('A stored file ID on this thread, such as f9x2cb7mn4. Omit for text.'),
  mediaType: z
    .string()
    .max(100)
    .regex(/^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/iu)
    .exactOptional()
    .describe(
      'A MIME type such as text/css. Defaults to the type inferred from the path or contents.',
    ),
};

const file = z.strictObject({
  path: path.describe('A relative path such as icons/wave.svg.'),
  ...fileFields,
});

export const writeSchema = z.strictObject({
  ...metadataShape,
  name: name
    .exactOptional()
    .describe('The widget name, such as Tide board. Omit only with copyFrom.'),
  widget: id
    .exactOptional()
    .describe('The widget to replace or restore, such as Tide board. Omit to create one.'),
  revision: id
    .exactOptional()
    .describe('The current draft revision, such as b4nj8hq2tp. Omit for a new widget.'),
  copyFrom: id
    .exactOptional()
    .describe('An earlier revision to restore, such as m5jqa9b3kt. Omit when supplying files.'),
  files: z
    .array(file)
    .max(128)
    .exactOptional()
    .describe('Files by relative path. Supply body text or a stored file ID, never both.'),
});

const change = z.strictObject({
  put: path
    .exactOptional()
    .describe('Write body or file at this relative path, such as index.html.'),
  ...fileFields,
  remove: path.exactOptional().describe('Delete this relative path, such as old.css.'),
  move: path.exactOptional().describe('Move this file, such as tide.js, to the path in to.'),
  to: path.exactOptional().describe('The new relative path for move, such as scripts/tide.js.'),
  path: path.exactOptional().describe('The relative path for a text edit, such as index.html.'),
  find: z
    .string()
    .min(1)
    .exactOptional()
    .describe('Literal text that occurs exactly once in path, such as <p>Tide</p>.'),
  replace: z
    .string()
    .exactOptional()
    .describe(
      'Text to substitute for find, such as <p>High tide</p>. Use an empty string to delete it.',
    ),
  metadata: manifestSchema
    .partial()
    .exactOptional()
    .describe('Replace only the named settings, such as {"entry":"panel.html"}.'),
});

export const editSchema = z.strictObject({
  widget,
  revision,
  changes: z
    .array(change)
    .min(1)
    .max(128)
    .describe(
      'In order. Put a file, remove a path, move a path to another, edit one literal match with path/find/replace, or set metadata fields.',
    ),
});

export const publishSchema = z.strictObject({ widget, revision });
const inputs = z.looseObject({}).exactOptional();

export const instantiateSchema = z.strictObject({
  widget,
  name: id.describe('A unique instance name, such as Jetty.'),
  inputs: inputs.describe('Initial values such as {"level":2}. Defaults to an empty object.'),
});

export const setInputsSchema = z.strictObject({
  instance,
  name: id.exactOptional().describe('A new name, such as Jetty. Omit to keep the current name.'),
  inputs: inputs.describe('Values such as {"level":2}. Omit to change only the name.'),
  replace: z
    .boolean()
    .exactOptional()
    .describe('Set true to discard omitted keys. By default only supplied top-level keys change.'),
});

const target = {
  widget: id
    .exactOptional()
    .describe('The widget name or ID, such as Tide board. Omit for an instance.'),
  instance: id
    .exactOptional()
    .describe('The instance name or ID, such as Jetty. Omit for a widget.'),
};

export const retireSchema = z.strictObject({
  ...target,
  retired: z
    .boolean()
    .exactOptional()
    .describe('Set false to restore. Defaults to true to retire.'),
  inputs: inputs.describe(
    'Replacement inputs for a restored instance, such as {"level":2}. Omit to reuse its values.',
  ),
});

const page = {
  offset: wholeNumber()
    .min(0)
    .exactOptional()
    .describe('Pass next from the last result, such as 20. Defaults to 0.'),
  limit: wholeNumber()
    .min(1)
    .max(50)
    .exactOptional()
    .describe('Items per page, such as 10. Defaults to 20.'),
};

export const listSchema = z.strictObject({
  widget: id
    .exactOptional()
    .describe(
      'A widget name or ID, such as Tide board, to list its instances. Omit to list widgets.',
    ),
  ...page,
});

export const readSchema = z.strictObject({
  ...target,
  revision: selectedRevision,
  history: z
    .boolean()
    .exactOptional()
    .describe('Set true to list revisions newest first. Omit to read the selected revision.'),
  path: path
    .exactOptional()
    .describe('A relative file path, such as index.html. Omit for the manifest and file list.'),
  ...page,
  limit: page.limit.describe(
    'Page size, such as 10. Defaults to 20 items or 16 Ki characters for files.',
  ),
});

export const previewSchema = z.strictObject({
  ...target,
  revision: selectedRevision,
  inputs: inputs.describe(
    'Sample values such as {"level":2}. Defaults to an empty object. Omit for an instance.',
  ),
  width: wholeNumber()
    .min(1)
    .max(3840)
    .exactOptional()
    .describe('Width in pixels, such as 640. Defaults to 1280.'),
  height: wholeNumber()
    .min(1)
    .max(3840)
    .exactOptional()
    .describe('Height in pixels, such as 480. Defaults to 720.'),
  theme: z.enum(['dark', 'light']).exactOptional().describe('Preview theme. Defaults to light.'),
});

export const sendSchema = z.strictObject({
  instance,
  data: z.unknown().describe('A single JSON message up to 16 KiB. Offline placements miss it.'),
});
