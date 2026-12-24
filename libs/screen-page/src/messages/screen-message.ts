import { z } from 'zod';
import { background } from '../background.ts';

const text = z.string();
const whole = z.int();
const json = z.json();
const pictureFit = z.enum(['whole', 'fill']);

// A part of a show or of the idle scene. A picture is an address on nixie's own origin.
const sceneBlock = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('markdown'), text }),
  z.object({ kind: z.literal('picture'), path: text, fit: pictureFit }),
]);

const scenePage = z.object({
  // The same while the same thing is shown, so a page that comes again isn't loaded again.
  shownID: text,
  instanceID: text,
  widgetID: text,
  name: text,
  revision: whole,

  // where its frame loads, below nixie's own origin
  path: text,
  inputs: json,

  // Changes when the inputs do.
  inputKey: text,

  // The events that the page may send, or null for any.
  events: z.record(text, json).nullable(),
  sources: z.array(text),
});

const sceneRegion = z.object({
  region: text,
  column: whole,
  row: whole,
  columnSpan: whole,
  rowSpan: whole,
  background: background.nullable(),
  page: scenePage.nullable(),
});

const tracks = z.array(text);
const sceneLayout = z.object({ columns: tracks, rows: tracks, regions: z.array(sceneRegion) });
const sceneShow = z.object({ shownID: text, block: sceneBlock });

export const scene = z.object({
  screenID: text,
  name: text,
  isOn: z.boolean(),
  show: sceneShow.nullable(),
  layout: sceneLayout.nullable(),
  idle: z.array(sceneBlock),
});

const wholeData = z.object({
  kind: z.literal('whole'),
  status: whole,
  type: text,
  fetchedAt: text,
});

const refusedCode = z.enum(['NOT_DECLARED', 'NOT_READY', 'REFUSED', 'FAILED']);
const refusedData = z.object({ kind: z.literal('refused'), code: refusedCode });
const dataEnd = z.discriminatedUnion('kind', [wholeData, refusedData]);

// What nixie sends to a page that draws a screen.
export const screenMessage = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('scene'), scene }),

  // for the page of one shown thing, from whoever sends it a message
  z.object({ kind: z.literal('message'), shownID: text, data: json }),

  // a source of the page has something newer to read
  z.object({ kind: z.literal('source-changed'), shownID: text, url: text }),

  // An answer to read-data. A body comes in parts, in order, and the last one has the end.
  z.object({ kind: z.literal('data'), readID: text, part: text, end: dataEnd.nullable() }),
]);

export type ScreenMessage = z.infer<typeof screenMessage>;

export type Scene = z.infer<typeof scene>;

export type SceneRegion = z.infer<typeof sceneRegion>;

export type ScenePage = z.infer<typeof scenePage>;

export type SceneBlock = z.infer<typeof sceneBlock>;
