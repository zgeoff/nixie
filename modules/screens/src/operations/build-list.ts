import { done, field } from '@heynixie/kernel';
import { z } from 'zod';
import { INSTANCE_TYPE, LAYOUT_TYPE, READ_IMPACT, SCREEN_TYPE } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { readSavedLayouts } from '../layout/read-saved-layouts.ts';
import type { ScreenRow } from '../state/read-screen-row.ts';
import { readShownScreen } from '../state/read-shown-screen.ts';
import type { ShownRegion, ShownScreen } from '../state/read-shown-screen.ts';
import type { ScreensParts, ScreensRead } from '../types.ts';
import { readRevision } from '../widgets/read-revision.ts';
import { readScreenName } from './read-screen-name.ts';

const words = z.array(z.string());
const until = field.time().nullable();

const listedRegion = z.object({
  region: z.string(),
  column: z.int(),
  row: z.int(),
  columnSpan: z.int(),
  rowSpan: z.int(),
  background: z.string().nullable(),
  instanceID: field.id(INSTANCE_TYPE).nullable(),
  until,
  packages: words,
  fetches: words,
});

const listedLayout = z.object({ columns: words, rows: words, regions: z.array(listedRegion) });

const savedLayout = z.object({
  layoutID: field.id(LAYOUT_TYPE),
  name: field.modelText(),
  savedAt: field.time(),
});

const showing = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('show'), fileID: z.string().nullable(), until }),
  z.object({ kind: z.literal('layout') }),
  z.object({ kind: z.literal('idle') }),
]);

const size = z.object({ width: z.int(), height: z.int(), pixelRatio: z.number() });

const listedScreen = z.object({
  screenID: field.id(SCREEN_TYPE),
  name: field.outsideText(),
  kind: z.enum(['screen', 'browser']),
  isSignedIn: z.boolean(),

  // what signs it out, or null once its sign-in has ended
  sessionID: z.string().nullable(),
  isOn: z.boolean(),
  isOnline: z.boolean(),
  offlineSince: field.time().nullable(),
  sentLastMessage: z.boolean(),
  size: size.nullable(),
  showing: showing.nullable(),
  layout: listedLayout.nullable(),
  savedLayouts: z.array(savedLayout),
});

type ListedScreen = z.input<typeof listedScreen>;

export function buildList(kit: ScreensKit, parts: ScreensParts) {
  return kit.operation({
    description:
      'Returns every screen: your wall screens and the browsers that show a screen page, with whether each is on and online, its size, what it shows and its saved layouts. Call it first to pick a screen, because no other tool has a default one. sentLastMessage marks the browser that wrote last. To see a screen as a picture, use screens_preview.',
    input: z.strictObject({}),
    output: z.array(listedScreen),
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List the screens', fields: [] }),
    apply: async (tx) => {
      const rows = await tx.db.selectFrom('screens_screens').selectAll().execute();
      const lastWriter = await parts.options.readLastWriter(tx.wired);

      const screens: ListedScreen[] = [];

      for (const row of rows) {
        const screen = await readListed(tx, parts, row, lastWriter);

        screens.push(screen);
      }

      return done(z.array(listedScreen).parse(screens));
    },
  });
}

type ListedRegion = z.input<typeof listedRegion>;

async function readListed(
  tx: ScreensRead,
  parts: ScreensParts,
  row: ScreenRow,
  lastWriter: string | null,
): Promise<ListedScreen> {
  const shown = await readShownScreen(tx, row, tx.nowMs);
  const saved = await readSavedLayouts(tx, row.screen_id);

  const isOnline = parts.live.isOnline(row.screen_id, tx.nowMs);
  const reported = isOnline ? parts.live.pickSize(row.screen_id) : null;
  const regions: ListedRegion[] = [];

  for (const region of shown.layout?.regions ?? []) {
    const listed = await readListedRegion(tx, parts, region);

    regions.push(listed);
  }

  const isSignedIn = await parts.options.isSessionLive(tx.wired, row.session_id);

  return {
    screenID: row.screen_id,
    name: await readScreenName(tx, parts.options, row.session_id),
    kind: row.is_wall === 1 ? 'screen' : 'browser',
    isSignedIn,
    sessionID: isSignedIn ? row.session_id : null,
    isOn: row.is_on === 1,
    isOnline,
    offlineSince: isOnline ? null : row.online_changed_at_ms,
    sentLastMessage: row.session_id === lastWriter,
    size:
      reported === null
        ? null
        : {
            width: reported.width,
            height: reported.height,
            pixelRatio: reported.pixelRatio,
          },
    showing: pickShowing(shown),
    layout:
      shown.layout === null
        ? null
        : { columns: shown.layout.columns, rows: shown.layout.rows, regions },
    savedLayouts: saved.map((layout) => ({
      layoutID: layout.layoutID,
      name: layout.name,
      savedAt: layout.savedAtMs,
    })),
  };
}

async function readListedRegion(
  tx: ScreensRead,
  parts: Pick<ScreensParts, 'versions'>,
  region: ShownRegion,
): Promise<ListedRegion> {
  const instance = region.page?.instance ?? null;

  const revision =
    instance === null
      ? null
      : await readRevision(tx, parts.versions, instance.widgetID, instance.revision);

  return {
    region: region.region,
    column: region.column,
    row: region.row,
    columnSpan: region.columnSpan,
    rowSpan: region.rowSpan,
    background: region.background,
    instanceID: instance?.instanceID ?? null,
    until: region.page?.endsAtMs ?? null,
    packages: [...(revision?.body.manifest.packages ?? [])],
    fetches: (revision?.body.manifest.sources ?? []).map((source) => source.url),
  };
}

type Showing = z.input<typeof showing>;

// What somebody at the screen sees. A layout shows once a region has a page or a background.
function pickShowing(shown: ShownScreen): Showing | null {
  if (shown.row.is_on === 0) {
    return null;
  }

  if (shown.show !== null) {
    const block = shown.show.block;

    return {
      kind: 'show',
      fileID: block.kind === 'picture' ? block.fileID : null,
      until: shown.show.endsAtMs,
    };
  }

  const isLayout = (shown.layout?.regions ?? []).some(
    (region) => region.page !== null || region.background !== null,
  );

  if (isLayout) {
    return { kind: 'layout' };
  }

  return shown.idle === null ? null : { kind: 'idle' };
}
