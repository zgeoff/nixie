import { defineFeature, done, field } from '@heynixie/kernel';
import type { AnyFeature, ReadTx, Scope, WriteTx } from '@heynixie/kernel';
import { messageType, messages, triggers, wakeRules } from '@heynixie/threads';
import type { AnyTrigger } from '@heynixie/threads';
import { z } from 'zod';
import { buildServerFeature } from './build-server-feature.ts';
import { createServerList, listedEvent, listedTool } from './create-server-list.ts';
import { toInputSchema } from './to-input-schema.ts';
import type { EventPage, McpClient, ServerEvent, ServerTool } from './types.ts';

interface McpTables {
  // The state a server wants back with the user's answers, by the send that asked.
  mcp_asks: { call_id: string; event_id: string };

  // How far each watched kind of event was read.
  mcp_places: { watch: string; cursor: string | null };
  mcp_seen: { watch: string; event_id: string };
}

interface McpScope extends Scope {
  readonly name: 'mcp';
  readonly tables: McpTables;
  readonly subjects: 'mcp.server' | 'mcp.call' | 'mcp.event' | 'mcp.watch';
}

const jsonObject = z.record(z.string(), z.json());
const serverTools = z.array(listedTool);
const serverEvents = z.array(listedEvent);

const LISTING = z.object({
  server: z.string(),
  tools: serverTools,
  events: serverEvents.optional(),
});

// What a thread waits for: one kind of event of one server, as the server lets it be narrowed.
const SERVER = z.object({ server: z.string() });
const WATCH = z.object({ server: z.string(), event: z.string(), arguments: jsonObject });
const WATCH_INPUT = WATCH.extend({ threadID: z.string() });

type Watch = z.infer<typeof WATCH>;

const toolNames = z.array(z.string());

// Tells the user and the assistant what a server changed. It wakes nobody.
const toolsChanged = messageType({
  value: z.object({ server: z.string(), added: toolNames, changed: toolNames, removed: toolNames }),
  words: (shown) => {
    const parts = [
      ...(shown.added.length === 0 ? [] : [`added ${shown.added.join(', ')}`]),
      ...(shown.changed.length === 0 ? [] : [`changed ${shown.changed.join(', ')}`]),
      ...(shown.removed.length === 0 ? [] : [`removed ${shown.removed.join(', ')}`]),
    ];

    return `${shown.server} ${parts.join('; ')}.`;
  },
  shownAs: () => 'tools-changed',
});

const happened = messageType({
  value: z.object({ server: z.string(), event: z.string(), data: field.outsideText() }),
  words: (shown) => `${shown.server} says ${shown.event}: ${shown.data}`,
  shownAs: () => 'event',
});

const skipped = messageType({
  value: z.object({ server: z.string(), event: z.string() }),
  words: (shown) =>
    `${shown.server} skipped some ${shown.event} events, so look at how things stand now.`,
  shownAs: () => 'event',
});

const POLL_MS = 30_000;
const SEEN = z.object({ watch: z.string(), eventID: z.string() });
const PLACE = z.object({ cursor: z.string().nullable() });

export interface McpOptions {
  readonly client: McpClient;

  // The thread where the user reads what a server changed.
  readonly homeThreadID: string;

  // Who may use the servers, by the names the capabilities table uses.
  readonly usableBy: readonly string[];
}

// A stand-in for MCP. Each server the user connects is a feature of its own, which this one brings.
export function createMcpFeature(options: McpOptions) {
  const list = createServerList();

  const kit = defineFeature<McpTables>()({
    name: 'mcp',
    subjects: { server: {}, call: {}, event: {}, watch: {} },
    migrations: [
      {
        name: 'create-mcp',
        up: async (db) => {
          await db.schema
            .createTable('mcp_asks')
            .addColumn('call_id', 'text', (column) => column.primaryKey())
            .addColumn('event_id', 'text', (column) => column.notNull())
            .execute();

          await db.schema
            .createTable('mcp_places')
            .addColumn('watch', 'text', (column) => column.primaryKey())
            .addColumn('cursor', 'text')
            .execute();

          await db.schema
            .createTable('mcp_seen')
            .addColumn('watch', 'text', (column) => column.notNull())
            .addColumn('event_id', 'text', (column) => column.notNull())
            .addUniqueConstraint('mcp_seen_once', ['watch', 'event_id'])
            .execute();
        },
      },
    ],
    uses: {
      threads: messages({ happened, skipped, toolsChanged }),
      rules: wakeRules({ match: WATCH }),

      // Each kind of event that a server lists is a trigger, under the server's name.
      triggers: triggers<McpScope>({ offers: {}, brings: () => buildEventTriggers(list.events) }),
    },
  });

  // A server's half-finished question is MCP's to keep, in MCP's own tables.
  const asks = {
    read: kit.readPort(readAsk),
    write: kit.port(writeAsk),
  };

  const build = (name: string, tools: readonly ServerTool[]) =>
    buildServerFeature({ name, tools, client: options.client, asks });

  // Built once for each listing, since the kernel asks on every use.
  const built = new Map<
    string,
    { readonly tools: readonly ServerTool[]; readonly feature: AnyFeature }
  >();

  const readServer = (name: string, tools: readonly ServerTool[]): AnyFeature => {
    const known = built.get(name);

    if (known?.tools === tools) {
      return known.feature;
    }

    const feature = build(name, tools);

    built.set(name, { tools, feature });

    return feature;
  };

  const pollOnce = async (
    read: <T>(work: (tx: ReadTx<McpScope>) => Promise<T>) => Promise<T>,
    write: <T>(work: (tx: WriteTx<McpScope>) => Promise<T>) => Promise<T>,
    watch: Watch,
  ): Promise<boolean> => {
    const key = toWatchKey(watch);

    const place = await read((tx) =>
      tx.db.selectFrom('mcp_places').select('cursor').where('watch', '=', key).executeTakeFirst(),
    );

    const page = await options.client.pollEvents({
      server: watch.server,
      name: watch.event,
      arguments: watch.arguments,
      cursor: place?.cursor ?? null,
    });

    await write((tx) => writePage(tx, watch, page));

    return page.hasMore;
  };

  // Keeps the new place in the same commit as what it delivers, so a crash reads the page again.
  const writePage = async (tx: WriteTx<McpScope>, watch: Watch, page: EventPage): Promise<void> => {
    const key = toWatchKey(watch);

    const news = [
      ...(page.truncated
        ? [{ kind: 'skipped' as const, id: `skipped-${page.cursor ?? 'now'}`, atMs: tx.nowMs }]
        : []),
      ...page.events.map((event) => ({
        kind: 'happened' as const,
        id: event.eventId,
        atMs: Date.parse(event.timestamp),
        data: JSON.stringify(event.data),
      })),
    ];

    for (const item of news) {
      const seen = await tx.db
        .selectFrom('mcp_seen')
        .select('event_id')
        .where('watch', '=', key)
        .where('event_id', '=', item.id)
        .executeTakeFirst();

      if (seen !== undefined) {
        continue;
      }

      const subject = tx.newSubject('mcp.event');

      await tx.append({
        kind: 'mcp.happened',
        subject,
        clear: { watch: key, eventID: item.id },
        payload: { data: item.kind === 'happened' ? item.data : '' },
      });

      const on = `${watch.server}.${watch.event}`;

      const heard =
        list.events.get(watch.server)?.some((event) => event.name === watch.event) === true
          ? await kit.uses.triggers.fire(tx.wired, on, {
              atMs: tx.nowMs,
              fits: (match) => JSON.stringify(match) === JSON.stringify(watch.arguments),
            })
          : [];

      const ruled = await kit.uses.rules.resolveWakes(tx.wired, {
        atMs: item.atMs,
        fits: (match) => toWatchKey(match) === key,
      });

      const wakes = [...ruled, ...heard];

      for (const woken of wakes) {
        const threadID = woken.threadID;
        const common = { key: `${threadID}/${subject.id}`, copies: [subject], wake: woken.wake };
        const about = { server: watch.server, event: watch.event };

        await (item.kind === 'happened'
          ? kit.uses.threads.deliver(tx.wired, threadID, 'happened', {
              ...common,
              value: { ...about, data: item.data },
            })
          : kit.uses.threads.deliver(tx.wired, threadID, 'skipped', { ...common, value: about }));
      }
    }

    await tx.append({
      kind: 'mcp.read',
      subject: { type: 'mcp.watch', id: key },
      clear: { cursor: page.cursor },
    });
  };

  const feature = kit.feature({
    usableBy: options.usableBy,
    features: () => [...list.servers].map(([name, tools]) => readServer(name, tools)),
    operations: {
      'mcp.list': kit.operation({
        description: 'Keeps what a server lists.',
        input: LISTING,
        output: z.null(),
        impact: () => ({
          changesData: true,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: (input) => ({ sentence: `List the tools of ${input.server}`, fields: [] }),
        apply: async (tx, input) => {
          await tx.append({
            kind: 'mcp.listed',
            subject: { type: 'mcp.server', id: input.server },
            clear: { listing: JSON.stringify(input) },
          });

          const change = pickChange(list.servers.get(input.server), input.tools);

          if (change !== null) {
            await kit.uses.threads.deliver(tx.wired, options.homeThreadID, 'toolsChanged', {
              key: tx.newID(),
              value: { server: input.server, ...change },
              copies: [],
              wake: false,
            });
          }

          return done(null);
        },
      }),
      'mcp.disconnect': kit.operation({
        description: 'Takes a server away, with everything it can do.',
        input: SERVER,
        output: z.null(),
        impact: () => ({
          changesData: true,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: (input) => ({ sentence: `Disconnect ${input.server}`, fields: [] }),
        apply: async (tx, input) => {
          await tx.append({
            kind: 'mcp.disconnected',
            subject: { type: 'mcp.server', id: input.server },
          });

          return done(null);
        },
      }),
      'mcp.watch': kit.operation({
        description: "Wakes a thread when something happens on one of the user's servers.",
        input: WATCH_INPUT,
        output: z.null(),
        impact: (input) => ({
          changesData: true,
          undoable: true,
          destinations: [],
          widensAccess: false,
          uses: [{ type: 'mcp.server', id: input.server }],
        }),
        describe: (input) => ({ sentence: `Watch ${input.event} on ${input.server}`, fields: [] }),
        apply: async (tx, input) => {
          const { threadID, ...match } = input;

          await kit.uses.rules.set(tx.wired, {
            match,
            threadID,
            sinceMs: 0,
            untilMs: null,
            windowMs: 0,
          });

          return done(null);
        },
      }),
    },
    inMemory: [list.projection],
    workers: [
      kit.worker({
        name: 'read-events',
        everyMs: POLL_MS,
        work: async (context) => {
          const watches = await context.read((tx) => readWatches(tx));

          for (const watch of watches) {
            let hasMore = true;

            while (hasMore && !context.signal.aborted) {
              hasMore = await pollOnce(context.read, context.write, watch);
            }
          }
        },
      }),
    ],
    projections: [
      kit.projection({
        name: 'asks',
        version: '1',
        kinds: ['mcp.asked'],
        reset: async (db) => {
          await db.deleteFrom('mcp_asks').execute();
        },
        apply: async (db, event) => {
          await db
            .insertInto('mcp_asks')
            .values({ call_id: event.subject.id, event_id: event.eventID })
            .onConflict((conflict) =>
              conflict.column('call_id').doUpdateSet({ event_id: event.eventID }),
            )
            .execute();
        },
        forget: () => Promise.resolve(),
      }),
      kit.projection({
        name: 'places',
        version: '1',
        kinds: ['mcp.read', 'mcp.happened'],
        reset: async (db) => {
          await db.deleteFrom('mcp_places').execute();
          await db.deleteFrom('mcp_seen').execute();
        },
        apply: async (db, event) => {
          if (event.kind === 'mcp.happened') {
            const seen = SEEN.parse(event.clear);

            await db
              .insertInto('mcp_seen')
              .values({ watch: seen.watch, event_id: seen.eventID })
              .execute();

            return;
          }

          const cursor = PLACE.parse(event.clear).cursor;

          await db
            .insertInto('mcp_places')
            .values({ watch: event.subject.id, cursor })
            .onConflict((conflict) => conflict.column('watch').doUpdateSet({ cursor }))
            .execute();
        },
        forget: () => Promise.resolve(),
      }),
    ],
  });

  const readWatches = async (tx: ReadTx<McpScope>): Promise<readonly Watch[]> => {
    const rules = await kit.uses.rules.readRules(tx.wired);
    const waits = await kit.uses.triggers.readWaits(tx.wired);

    const watches = [
      ...rules.map((rule) => rule.match),
      ...waits.map((wait): Watch => {
        const [server = '', event = ''] = wait.on.split('.');

        return { server, event, arguments: jsonObject.parse(wait.match) };
      }),
    ];

    return [...new Map(watches.map((watch) => [JSON.stringify(watch), watch])).values()];
  };

  return feature;
}

function buildEventTriggers(
  events: ReadonlyMap<string, readonly ServerEvent[]>,
): Readonly<Record<string, AnyTrigger>> {
  return Object.fromEntries(
    [...events].flatMap(([server, kinds]) =>
      kinds.flatMap((event): [string, AnyTrigger][] => {
        const match = toInputSchema(event.inputSchema);

        return match === null
          ? []
          : [
              [
                `${server}.${event.name}`,
                { description: event.description, match, whileRunning: 'count' },
              ],
            ];
      }),
    ),
  );
}

const ASKED = z.object({ requestState: z.string() });

async function readAsk(tx: ReadTx<McpScope>, callID: string): Promise<string | null> {
  const row = await tx.db
    .selectFrom('mcp_asks')
    .select('event_id')
    .where('call_id', '=', callID)
    .executeTakeFirst();

  const read = row === undefined ? null : await tx.readPayload(row.event_id);

  return read?.kind === 'present' ? ASKED.parse(read.payload).requestState : null;
}

async function writeAsk(tx: WriteTx<McpScope>, callID: string, requestState: string) {
  await tx.append({
    kind: 'mcp.asked',
    subject: { type: 'mcp.call', id: callID },
    payload: { requestState },
  });
}

// A stand-in's key, in the clear. The real one is a digest, since a user wrote the arguments.
function toWatchKey(watch: Watch): string {
  return JSON.stringify([watch.server, watch.event, watch.arguments]);
}

interface ToolsChange {
  added: string[];
  changed: string[];
  removed: string[];
}

// What a listing changed, or null for a server's first one and for one that changed nothing.
function pickChange(
  before: readonly ServerTool[] | undefined,
  now: readonly ServerTool[],
): ToolsChange | null {
  if (before === undefined) {
    return null;
  }

  const old = new Map(before.map((tool) => [tool.name, JSON.stringify(tool)]));
  const names = new Set(now.map((tool) => tool.name));

  const added = now.filter((tool) => !old.has(tool.name));

  const changed = now.filter(
    (tool) => old.has(tool.name) && old.get(tool.name) !== JSON.stringify(tool),
  );

  const removed = before.filter((tool) => !names.has(tool.name));

  return added.length + changed.length + removed.length === 0
    ? null
    : {
        added: added.map((tool) => tool.name),
        changed: changed.map((tool) => tool.name),
        removed: removed.map((tool) => tool.name),
      };
}
