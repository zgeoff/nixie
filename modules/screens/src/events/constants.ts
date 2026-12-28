import { background } from '@heynixie/screen-page';
import { z } from 'zod';

const id = z.string();
const atMs = z.int();

export const connectedClear = z.object({ sessionID: id, isWall: z.boolean() });
export const switchedClear = z.object({ isOn: z.boolean() });

// nixie's own copy of a picture that a screen shows, which stays when the original is forgotten.
export const pictureKeptPayload = z.object({ originalID: id, isPhoto: z.boolean() });

export const shownClear = z.object({
  lastsMs: z.int().nullable(),

  // Its time starts when the screen is back.
  isWaiting: z.boolean(),
});

const fit = z.enum(['whole', 'fill']);
const markdownBlock = z.object({ kind: z.literal('markdown'), text: z.string() });

const pictureBlock = z.object({
  kind: z.literal('picture'),
  fileID: id,
  fit,

  // the event that kept it, whose words are gone once the picture is
  keptID: id,
});

const block = z.discriminatedUnion('kind', [markdownBlock, pictureBlock]);

export type Block = z.infer<typeof block>;

export const shownPayload = z.object({ block });
export const idlePayload = z.object({ blocks: z.array(block) });
const layoutRegionClear = z.object({ regionID: id, isKept: z.boolean() });

export const layoutSetClear = z.object({ regions: z.array(layoutRegionClear) });

// Something in a region, and when it ends, or null for one that stays.
const timedClear = z.object({ instanceID: id, endsAtMs: atMs.nullable() });

const restoredRegionClear = z.object({
  regionID: id,
  shownID: id.nullable(),
  instanceID: id.nullable(),
  endsAtMs: atMs.nullable().default(null),

  // what shows again once that has ended, the next one first
  covered: z.array(timedClear.extend({ shownID: id })).default([]),
});

export const layoutRestoredClear = z.object({
  layoutID: id,
  actionID: id,
  regions: z.array(restoredRegionClear),
});

const gridRegion = z.object({
  regionID: id,
  region: z.string(),
  column: z.int(),
  row: z.int(),
  columnSpan: z.int(),
  rowSpan: z.int(),
  background: background.nullable(),
});

export type GridRegion = z.infer<typeof gridRegion>;

// The grid of a layout, with the name and the place of each region.
export const gridPayload = z.object({
  columns: z.array(z.string()),
  rows: z.array(z.string()),
  regions: z.array(gridRegion),
});

export type GridPayload = z.infer<typeof gridPayload>;

const savedRegionClear = z.object({
  regionID: id,
  instanceID: id.nullable(),
  endsAtMs: atMs.nullable().default(null),

  // what shows again once that has ended, the next one first
  covered: z.array(timedClear).default([]),
});

export type SavedRegion = z.infer<typeof savedRegionClear>;

export const layoutSavedClear = z.object({ screenID: id, regions: z.array(savedRegionClear) });
export const layoutSavedPayload = z.object({ name: z.string(), grid: gridPayload });

export const placedClear = z.object({
  regionID: id,

  // both null for a region that was emptied
  shownID: id.nullable(),
  instanceID: id.nullable(),
  revision: z.int().nullable(),
  endsAtMs: atMs.nullable(),
  atEnd: z.enum(['blank', 'previous']),
  actionID: id,
});

export const tappedClear = z.object({
  regionID: id,
  shownID: id,
  instanceID: id,
  revision: z.int(),
  hasWoken: z.boolean(),
});

export const instanceClear = z.object({ widgetID: id });

export const instancePayload = z.object({
  name: z.string(),
  inputs: z.record(z.string(), z.json()),
});

export type InstanceWords = z.infer<typeof instancePayload>;

export const publishedClear = z.object({ revision: z.int(), actionID: id });

const addedFile = z.object({
  fileID: id,
  digest: z.string(),
  bytes: z.int(),
  isPhoto: z.boolean(),
});

export type AddedFile = z.infer<typeof addedFile>;

// What a widget's version says of itself, beside what the versions helpers keep.
export const widgetVersionClear = z.object({ added: z.array(addedFile).default([]) });

export const packageClear = z.object({
  fileID: id,
  digest: z.string(),
  bytes: z.int(),
  sha512: z.string(),
  paths: z.array(z.string()),
});

export const wokeTimes = z.array(atMs);
