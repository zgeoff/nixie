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

const source = z.strictObject({
  url: z.string().min(1).max(2000),
  refreshMinutes: wholeNumber()
    .min(refreshMinutesRange.min)
    .max(refreshMinutesRange.max)
    .exactOptional(),
});

const metadataShape = {
  name: id,
  description: z.string().max(2048).exactOptional(),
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
  body: z.string().exactOptional(),
  file: id.exactOptional(),
  mediaType: z
    .string()
    .max(100)
    .regex(/^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/iu)
    .exactOptional(),
};

const file = z.strictObject({ path, ...fileFields });

export const writeSchema = z.strictObject({
  ...metadataShape,
  name: id.exactOptional(),
  widget: id.exactOptional(),
  revision: id.exactOptional(),
  copyFrom: id.exactOptional(),
  files: z
    .array(file)
    .max(128)
    .exactOptional()
    .describe('Files by relative path. Supply body text or a stored file ID, never both.'),
});

const change = z.strictObject({
  put: path.exactOptional(),
  ...fileFields,
  remove: path.exactOptional(),
  move: path.exactOptional(),
  to: path.exactOptional(),
  path: path.exactOptional(),
  find: z.string().min(1).exactOptional(),
  replace: z.string().exactOptional(),
  metadata: manifestSchema.partial().exactOptional(),
});

export const editSchema = z.strictObject({
  widget: id,
  revision: id,
  changes: z
    .array(change)
    .min(1)
    .max(128)
    .describe(
      'In order. Put a file, remove a path, move a path to another, edit one literal match with path/find/replace, or set metadata fields.',
    ),
});

export const publishSchema = z.strictObject({ widget: id, revision: id });
const inputs = z.looseObject({}).exactOptional();

export const instantiateSchema = z.strictObject({ widget: id, name: id, inputs });

export const setInputsSchema = z.strictObject({
  instance: id,
  name: id.exactOptional(),
  inputs,
  replace: z.boolean().exactOptional(),
});

const target = { widget: id.exactOptional(), instance: id.exactOptional() };

export const retireSchema = z.strictObject({
  ...target,
  retired: z.boolean().exactOptional(),
  inputs,
});

const page = {
  offset: wholeNumber().min(0).exactOptional(),
  limit: wholeNumber().min(1).max(50).exactOptional(),
};

export const listSchema = z.strictObject({ widget: id.exactOptional(), ...page });

export const readSchema = z.strictObject({
  ...target,
  revision: id.exactOptional(),
  history: z.boolean().exactOptional(),
  path: path.exactOptional(),
  ...page,
});

export const previewSchema = z.strictObject({
  ...target,
  revision: id.exactOptional(),
  inputs,
  width: wholeNumber().min(1).max(3840).exactOptional(),
  height: wholeNumber().min(1).max(3840).exactOptional(),
  theme: z.enum(['dark', 'light']).exactOptional(),
});

export const sendSchema = z.strictObject({
  instance: id,
  data: z.unknown().describe('A single JSON message up to 16 KiB. Offline placements miss it.'),
});
