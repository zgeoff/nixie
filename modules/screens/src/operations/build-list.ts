import { done, field } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { READ_IMPACT, SCREEN_TYPE } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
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
  until,
  packages: words,
  fetches: words,
});

const listedLayout = z.object({ columns: words, rows: words, regions: z.array(listedRegion) });

const showing = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('show'), fileID: field.file().nullable(), until }),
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
  isOnCall: z.boolean(),
  size: size.nullable(),
  showing: showing.nullable(),
  layout: listedLayout.nullable(),
});

type ListedScreen = z.input<typeof listedScreen>;

const inputSchema = z.strictObject({});
const outputSchema = z.array(listedScreen);

// The session that sent your last message, and the one that carries your live call.
interface MarkedSessions {
  readonly lastWriter: string | null;
  readonly caller: string | null;
}

export function buildList(kit: ScreensKit, parts: ScreensParts) {
  return kit.operation({
    description:
      'Returns every screen: the wall screens of {{ owner.name }} and every browser that is signed in to nixie, with whether each is on and online, its size and what it shows. Call it first to pick a screen, because no other tool has a default one. sentLastMessage marks the browser that wrote last, and isOnCall the one that carries a live call. For the instance in one region, use screens_read, and for the saved layouts, screens_list_layouts. To see a screen as a picture, use screens_preview. The size and what it shows are null while a screen is offline.',
    input: inputSchema,
    output: outputSchema,
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List the screens', fields: [] }),
    apply: async (tx) => {
      const rows = await tx.db.selectFrom('screens_screens').selectAll().execute();

      const sessions: MarkedSessions = {
        lastWriter: await parts.options.readLastWriter(tx.wired),
        caller: await parts.options.readCallSession(tx.wired),
      };

      const screens: ListedScreen[] = [];

      for (const row of rows) {
        const screen = await readListed(tx, parts, row, sessions);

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
  sessions: MarkedSessions,
): Promise<ListedScreen> {
  const shown = await readShownScreen(tx, row, tx.nowMs);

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
    offlineSince: isOnline ? null : pickOfflineSinceMs(parts, row),
    sentLastMessage: row.session_id === sessions.lastWriter,
    isOnCall: row.session_id === sessions.caller,
    size:
      reported === null
        ? null
        : {
            width: reported.width,
            height: reported.height,
            pixelRatio: reported.pixelRatio,
          },
    showing: isOnline ? pickShowing(shown) : null,
    layout:
      shown.layout === null
        ? null
        : { columns: shown.layout.columns, rows: shown.layout.rows, regions },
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
    until: region.page?.endsAtMs ?? null,
    packages: [...(revision?.body.manifest.packages ?? [])],
    fetches: (revision?.body.manifest.sources ?? []).map((source) => source.url),
  };
}

// Null for a screen that closed while nixie was down, until a worker writes that it went.
function pickOfflineSinceMs(parts: Pick<ScreensParts, 'live'>, row: ScreenRow): number | null {
  return row.is_online === 1 ? parts.live.pickClosedAtMs(row.screen_id) : row.online_changed_at_ms;
}

type Showing = z.input<typeof showing>;

// What somebody at the screen sees. A layout shows once a region has a page or a background.
function pickShowing(shown: ShownScreen): Showing | null {
  if (shown.row.is_on === 0) {
    return null;
  }

  if (shown.show !== null) {
    const fileID = match(shown.show.block)
      .with({ kind: 'markdown' }, () => null)
      .with({ kind: 'picture' }, (picture) => picture.originalID)
      .exhaustive();

    return { kind: 'show', fileID, until: shown.show.endsAtMs };
  }

  const isLayout = (shown.layout?.regions ?? []).some(
    (region) => region.page !== null || region.background !== null,
  );

  if (isLayout) {
    return { kind: 'layout' };
  }

  return shown.idle === null ? null : { kind: 'idle' };
}
