import { defineFeature, done, meaning, refuse } from '@heynixie/kernel';
import type { Impact, SubjectRef, WiredPort } from '@heynixie/kernel';
import { z } from 'zod';
import type { ConnectionSocket, LiveConnection, PageRoute } from '../types.ts';

interface ScreenTables {
  screens_screens: { session_id: string; width: number; text: string };
}

interface ScreenOptions {
  // The session an action came from. The distribution passes it, so this feature names no sign-in.
  readonly pickSessionID: (cause: readonly SubjectRef[]) => string | null;

  // Runs while a tap prepares, so a test can change the world before the tap commits.
  readonly beforeTap: () => Promise<void>;
}

const WRITES: Impact = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
};

const viewOutput = z.object({ sessionID: z.string(), text: z.string() });
const viewInput = z.object({ width: z.int() });
const tapInput = z.object({ button: z.string() });
const errorInput = z.object({ message: z.string() });
const tapOutput = z.object({ tapID: meaning.id('screens.tap'), sessionID: z.string() });
const listOutput = z.object({ screens: z.array(z.string()) });
const openedPayload = z.object({ width: z.int(), text: z.string() });
const noScreen = z.object({ kind: z.literal('no-screen') });

// Screens on a wall: each session that opens the view is one screen, which shows its own text and
// can only tap and size itself. It names neither the sign-in feature nor the transport's routes.
export function createScreensFeature(options: ScreenOptions) {
  const kit = defineFeature<ScreenTables>()({
    name: 'screens',
    subjects: { screen: { shortIDPrefix: 'p' }, tap: { shortIDPrefix: 'j' } },
    migrations: [
      {
        name: 'create-screens',
        up: async (db) => {
          await db.schema
            .createTable('screens_screens')
            .addColumn('session_id', 'text', (column) => column.primaryKey())
            .addColumn('width', 'integer', (column) => column.notNull())
            .addColumn('text', 'text', (column) => column.notNull())
            .execute();
        },
      },
    ],
  });

  const open = new Map<string, ConnectionSocket>();
  const frames = new Map<string, string>();

  const heard: string[] = [];

  const writeFrame = (sessionID: string, text: string) => {
    const ticket = crypto.randomUUID();

    frames.set(ticket, `<p>${text}</p>`);
    open.get(sessionID)?.send(JSON.stringify({ frame: `/rpc/pages/screens/${ticket}` }));
  };

  const sessionEnded: WiredPort<[sessionID: string], void> = kit.port(
    async (tx, sessionID: string) => {
      const screen = await tx.db
        .selectFrom('screens_screens')
        .select('session_id')
        .where('session_id', '=', sessionID)
        .executeTakeFirst();

      if (screen !== undefined) {
        await tx.append({
          kind: 'screens.ended',
          subject: { type: 'screens.screen', id: sessionID },
          payload: {},
        });
      }
    },
  );

  const view: LiveConnection = {
    operation: 'screens.view',
    open: (value, socket) => {
      const viewed = viewOutput.parse(value);

      open.set(viewed.sessionID, socket);

      writeFrame(viewed.sessionID, viewed.text);

      return {
        receive: (data) => {
          const text = typeof data === 'string' ? data : new TextDecoder().decode(data);

          heard.push(text);
        },
        closed: () => {
          open.delete(viewed.sessionID);
        },
      };
    },
  };

  const page: PageRoute = {
    name: 'screens',
    answer: (ticket) => {
      const frame = frames.get(ticket);

      const response =
        frame === undefined
          ? new Response('not found', { status: 404 })
          : new Response(frame, { headers: { 'content-type': 'text/html' } });

      return Promise.resolve(response);
    },
  };

  return {
    sessionEnded,
    view,
    page,
    heard,
    isOpen: (sessionID: string) => open.has(sessionID),
    feature: kit.feature({
      projections: [
        kit.projection({
          name: 'screens',
          version: '1',
          kinds: ['screens.opened', 'screens.ended'],
          reset: async (db) => {
            await db.deleteFrom('screens_screens').execute();
          },
          apply: async (db, event) => {
            await db
              .deleteFrom('screens_screens')
              .where('session_id', '=', event.subject.id)
              .execute();

            if (event.kind === 'screens.opened') {
              const opened = openedPayload.parse(event.data);

              await db
                .insertInto('screens_screens')
                .values({ session_id: event.subject.id, ...opened })
                .execute();
            }
          },
          forget: async (db, event) => {
            await db
              .deleteFrom('screens_screens')
              .where('session_id', '=', event.subject.id)
              .execute();
          },
        }),
      ],
      operations: {
        'screens.view': kit.operation({
          description: 'Opens the screen of the session that asks.',
          input: viewInput,
          output: viewOutput,
          refusal: noScreen,
          impact: () => WRITES,
          describe: () => ({ sentence: 'Open a screen', fields: [] }),
          apply: async (tx, input) => {
            const sessionID = options.pickSessionID(tx.action.cause);

            if (sessionID === null) {
              return refuse({ kind: 'no-screen' as const });
            }

            await tx.append({
              kind: 'screens.opened',
              subject: { type: 'screens.screen', id: sessionID },
              payload: { width: input.width, text: 'Good morning' },
            });

            return done({ sessionID, text: 'Good morning' });
          },
        }),
        'screens.tap': kit.operation({
          description: 'Records a tap on the screen of the session that asks.',
          input: tapInput,
          output: tapOutput,
          refusal: noScreen,
          impact: () => WRITES,
          describe: () => ({ sentence: 'Tap a screen', fields: [] }),
          prepare: () => options.beforeTap(),
          apply: async (tx, input) => {
            const sessionID = options.pickSessionID(tx.action.cause);

            const screen = await tx.db
              .selectFrom('screens_screens')
              .select('session_id')
              .where('session_id', '=', sessionID ?? '')
              .executeTakeFirst();

            if (screen === undefined) {
              return refuse({ kind: 'no-screen' as const });
            }

            const tap = tx.newSubject('screens.tap');

            return done({ tapID: tap.id, sessionID: `${screen.session_id}:${input.button}` });
          },
        }),
        'screens.report-error': kit.operation({
          description: 'Reports that a page failed on the screen of the session that asks.',
          input: errorInput,
          output: z.null(),
          impact: () => WRITES,
          describe: () => ({ sentence: 'Report a page error', fields: [] }),
          apply: () => done(null),
        }),
        'screens.reset': kit.operation({
          description: 'Clears every screen for good.',
          input: z.object({}),
          output: z.null(),
          impact: () => ({ ...WRITES, undoable: false }),
          describe: () => ({ sentence: 'Clear every screen', fields: [] }),
          apply: () => done(null),
        }),
        'screens.list': kit.operation({
          description: 'Lists every screen.',
          input: z.object({}),
          output: listOutput,
          impact: () => ({ ...WRITES, changesData: false }),
          describe: () => ({ sentence: 'List the screens', fields: [] }),
          apply: async (tx) => {
            const rows = await tx.db.selectFrom('screens_screens').select('session_id').execute();

            return done({ screens: rows.map((row) => row.session_id) });
          },
        }),
      },
    }),
  };
}
