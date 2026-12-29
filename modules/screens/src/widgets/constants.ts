import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { REFRESH_MINUTES, WIDGET_LIMITS } from '../constants.ts';

// Where a page finds its declared pictures, each by the ID of the file that it was copied from.
export const PICTURES = 'pictures/';

// Where a page finds the files of its declared packages.
export const PACKAGES = 'packages/';
export const DEFAULT_ENTRY = 'index.html';
const jsonSchema = z.record(z.string(), z.json());

const refreshMinutes = z
  .int()
  .min(REFRESH_MINUTES.min)
  .max(REFRESH_MINUTES.max)
  .describe('Minutes between reads, such as 30. Leave it out to read once.')
  .optional();

const source = z.strictObject({
  url: z
    .string()
    .min(1)
    .max(2000)
    .describe(
      'An HTTPS address such as https://tides.example/north.json, or an HTTP address on a private network.',
    ),
  within: z
    .string()
    .describe(
      'The private network that the address is in, such as 192.168.1.0/24, for one at home. You can leave it out for a private IPv4 address.',
    )
    .optional(),
  refreshMinutes,
});

const eventName = z.string().min(1).max(64);

// What a widget declares: its page, what it takes and sends, and what it loads.
export const widgetManifest = z.strictObject({
  description: z.string().max(2048).describe('What the widget is for.').optional(),
  entry: z.string().max(230).describe('The path of its page. index.html when left out.').optional(),
  inputs: jsonSchema
    .describe(
      'A JSON Schema of its inputs, up to 12 levels deep, with type, description, properties, required, additionalProperties, items and enum alone.',
    )
    .optional(),
  events: z
    .record(eventName, jsonSchema)
    .describe(
      'The data of each event that the page sends, by name, as the same kind of schema. Left out, it may send any.',
    )
    .optional(),
  packages: z
    .array(z.string().max(230))
    .max(WIDGET_LIMITS.packages)
    .describe('Packages that nixie holds, each with its exact version, such as chart.js@4.4.6.')
    .optional(),
  images: z
    .array(field.file({ types: ['image/*'] }))
    .max(WIDGET_LIMITS.images)
    .describe(
      'Pictures that the page draws with nixie.image. nixie copies each one into the widget.',
    )
    .optional(),
  sources: z
    .array(source)
    .max(WIDGET_LIMITS.sources)
    .describe('What the page reads with nixie.data.')
    .optional(),
});

export type WidgetManifest = z.infer<typeof widgetManifest>;

const projectFile = z.object({
  path: z.string(),
  fileID: z.string(),
  mediaType: z.string(),
  bytes: z.int(),
  digest: z.string(),

  // The original file, or null for text written directly into the widget.
  originalID: z.string().nullable(),
});

export type ProjectFile = z.infer<typeof projectFile>;

// A declared picture: the copy that the widget holds, by the file it was made from.
const widgetImage = z.object({
  originalID: z.string(),
  fileID: z.string(),
  bytes: z.int(),

  // What an earlier system called the picture, which the page's own script still asks for.
  earlierID: z.string().optional(),
});

export type WidgetImage = z.infer<typeof widgetImage>;

const packageFile = z.object({
  // the file of the widget that names it
  from: z.string(),

  // as that file writes it, and the path that a browser opens for it, such as packages/ink@1.2.3/ink.js
  path: z.string(),
  opened: z.string(),
});

// What the page of a revision needs before a screen can show it, read from its files as they were
// written.
const pageNeeds = z.object({
  // what is wrong with it, whatever nixie holds
  problems: z.array(z.string()),

  // what it loads from packages, which nixie may hold later
  packageFiles: z.array(packageFile),
});

export type PageNeeds = z.infer<typeof pageNeeds>;

export const widgetBody = z.object({
  name: z.string(),
  manifest: widgetManifest,
  files: z.array(projectFile),
  images: z.array(widgetImage),

  // null for a revision that says nothing of it, whose files a publish still reads
  needs: pageNeeds.nullable().default(null),
});

export type WidgetBody = z.infer<typeof widgetBody>;
