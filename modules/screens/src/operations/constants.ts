import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { INSTANCE_TYPE, LAYOUT_TYPE, SCREEN_TYPE, WIDGET_TYPE } from '../constants.ts';

export const screenIDField = field.id(SCREEN_TYPE).describe('A screen from screens_list.');

export const layoutIDField = field
  .id(LAYOUT_TYPE)
  .describe('A saved layout from screens_list_layouts.');

export const widgetIDField = field.id(WIDGET_TYPE).describe('A widget from screens_list_widgets.');

export const instanceIDField = field
  .id(INSTANCE_TYPE)
  .describe('An instance from screens_list_widgets.');

export const regionField = z
  .string()
  .max(32)
  .describe('The name of a region of the layout, such as side.');

export const minutesField = z
  .int()
  .min(1)
  .max(1440)
  .describe('How long it stays, such as 10. Left out, it stays until something replaces it.')
  .optional();

export const fitField = z
  .enum(['whole', 'fill'])
  .describe(
    'whole shows all of the picture, and fill covers its part of the screen and cuts off what is over. whole when left out.',
  )
  .optional();

// What the connection of a page opens with.
export const viewOutput = z.object({ screenID: field.id(SCREEN_TYPE) });
const words = z.array(z.string()).readonly();
const misfit = z.object({ name: z.string(), problems: words });

// Every reason that an operation of screens refuses for.
export const refusals = {
  noScreen: z.object({ kind: z.literal('no-screen') }),
  screenOff: z.object({ kind: z.literal('screen-off') }),
  offline: z.object({ kind: z.literal('offline') }),
  imagesOff: z.object({ kind: z.literal('images-off') }),
  noPicture: z.object({ kind: z.literal('no-picture'), fileID: z.string() }),
  badGrid: z.object({ kind: z.literal('bad-grid'), reason: z.string() }),
  noRegion: z.object({ kind: z.literal('no-region'), regions: words }),
  noLayout: z.object({ kind: z.literal('no-layout') }),
  signedIn: z.object({ kind: z.literal('signed-in') }),
  missing: z.object({ kind: z.literal('missing') }),
  noInstance: z.object({ kind: z.literal('no-instance') }),
  retired: z.object({ kind: z.literal('retired') }),
  hasSecret: z.object({ kind: z.literal('has-secret'), site: z.string() }),
  privateSite: z.object({ kind: z.literal('private-site'), site: z.string() }),
  stale: z.object({ kind: z.literal('stale'), revision: z.int() }),
  nameTaken: z.object({ kind: z.literal('name-taken'), name: z.string() }),
  badWidget: z.object({ kind: z.literal('bad-widget'), problems: words }),
  invalidPath: z.object({ kind: z.literal('invalid-path'), path: z.string() }),
  noFile: z.object({ kind: z.literal('no-file'), path: z.string() }),
  pathTaken: z.object({ kind: z.literal('path-taken'), path: z.string() }),
  noMatch: z.object({ kind: z.literal('no-match'), path: z.string() }),
  noOriginal: z.object({ kind: z.literal('no-original'), fileID: z.string() }),
  tooLarge: z.object({
    kind: z.literal('too-large'),
    limit: z.enum(['file', 'project', 'total']),
  }),
  notPublished: z.object({ kind: z.literal('not-published') }),
  inputsDoNotFit: z.object({
    kind: z.literal('inputs-do-not-fit'),
    instances: z.array(misfit).readonly(),
  }),
  inUse: z.object({
    kind: z.literal('in-use'),

    // each names a screen, and somebody else may have named that
    places: z.array(field.outsideText()).readonly(),
  }),
  listChanged: z.object({ kind: z.literal('list-changed') }),
  notShownNow: z.object({ kind: z.literal('not-shown-now') }),
  tooMany: z.object({ kind: z.literal('too-many') }),
  notExact: z.object({ kind: z.literal('not-exact') }),
  noRenderer: z.object({ kind: z.literal('no-renderer') }),
  alreadyAdded: z.object({ kind: z.literal('already-added') }),
  tooBig: z.object({ kind: z.literal('too-big') }),
  badPackage: z.object({ kind: z.literal('bad-package'), reason: z.string() }),
  registryUnavailable: z.object({ kind: z.literal('registry-unavailable') }),
  notDeclared: z.object({ kind: z.literal('not-declared'), problems: words }),
} as const;

export type ScreensRefusal = z.infer<(typeof refusals)[keyof typeof refusals]>;
