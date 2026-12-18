import { SendHeldError, defineFeature, done, field, refuse } from '@heynixie/kernel';
import type { AnyOperation, ReadTx, Scope, WriteTx } from '@heynixie/kernel';
import { messageType, messages, wakeRules } from '@heynixie/threads';
import { z } from 'zod';
import { createToolList, listedTool } from './create-tool-list.ts';
import type { KnownTool } from './create-tool-list.ts';
import { toInputSchema } from './to-input-schema.ts';
import type { EventPage, McpClient } from './types.ts';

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
const tools = z.array(listedTool);
const LISTING = z.object({ server: z.string(), tools });
const GONE = z.object({ message: z.string() });
const ANSWER = z.object({ text: field.outsideText() });

// What a thread waits for: one kind of event of one server, as the server lets it be narrowed.
const WATCH = z.object({ server: z.string(), event: z.string(), arguments: jsonObject });
const WATCH_INPUT = WATCH.extend({ threadID: z.string() });

type Watch = z.infer<typeof WATCH>;

const names = z.array(z.string());

// Tells the user and the assistant what a server changed. It wakes nobody.
const toolsChanged = messageType({
  value: z.object({ server: z.string(), added: names, changed: names, removed: names }),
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

// A stand-in for MCP: each tool of each server is an operation of its own, which comes and goes.
// homeThreadID: the thread where the user reads what a server changed.
export function createMcpFeature(client: McpClient, homeThreadID: string) {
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
    },
  });

  const list = createToolList();

  // One tool as an operation. It is written as any other, with what the server said filled in.
  const buildTool = (tool: KnownTool): AnyOperation | null => {
    const input = toInputSchema(tool.inputSchema);
    const hints = tool.annotations ?? {};
    const isReadOnly = hints.readOnlyHint === true;

    if (input === null) {
      return null;
    }

    return kit.operation({
      description: tool.description,
      input,
      content: collectTextArguments(tool),
      output: ANSWER,
      refusal: GONE,
      describeRefusal: (refused) => refused.message,
      impact: () => ({
        changesData: !isReadOnly,
        undoable: isReadOnly || hints.destructiveHint === false,
        widensAccess: false,
        destinations: [{ kind: 'server', id: tool.server }],
        uses: [{ type: 'mcp.server', id: tool.server }],
      }),
      describe: (given) => ({
        sentence: tool.isGone
          ? `${tool.server} no longer has ${tool.name}`
          : `Run ${tool.name} on ${tool.server}`,
        fields: [{ label: 'Input', value: JSON.stringify(given) }],
        basis: tool.isGone ? 'gone' : tool.version,
      }),
      apply: (tx, given) =>
        tool.isGone
          ? refuse({ message: `${tool.server} no longer has ${tool.name}` })
          : tx.send(given),
      send: {
        intent: jsonObject,
        retry: { kind: isReadOnly || hints.idempotentHint === true ? 'repeatable' : 'never' },
        waitMs: 30_000,
        attempt: async (intent, context) => {
          const requestState =
            context.given === null ? null : await context.read((tx) => readAsk(tx, context.key));

          const reply = await client.callTool({
            server: tool.server,
            tool: tool.name,
            input: intent,
            answered:
              requestState === null ? null : { requestState, inputResponses: context.given },
          });

          if (reply.kind === 'complete') {
            return reply.text;
          }

          await context.write((tx) => writeAsk(tx, context.key, reply.requestState));

          throw new SendHeldError(`${tool.server} asks: ${reply.message}`, {
            fields: Object.entries(reply.requestedSchema.properties).map(([label, schema]) => ({
              label,
              value: '',
              edit: { path: [label], kind: 'schema', schema },
            })),
          });
        },
        record: (_tx, _intent, outcome) => {
          const text = outcome.kind === 'done' ? outcome.sent : null;
          const answer = text === null ? undefined : done({ text });

          return Promise.resolve(answer);
        },
      },
    });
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

    const page = await client.pollEvents({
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

      const wakes = await kit.uses.rules.resolveWakes(tx.wired, {
        atMs: item.atMs,
        fits: (match) => toWatchKey(match) === key,
      });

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
    operations: {
      'mcp.tools': kit.changing({
        list: list.readNames,
        find: (name) => {
          const tool = list.tools.get(name);

          return tool === undefined ? null : buildTool(tool);
        },
      }),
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

          const change = pickChange(list.tools, input);

          if (change !== null) {
            await kit.uses.threads.deliver(tx.wired, homeThreadID, 'toolsChanged', {
              key: tx.newID(),
              value: { server: input.server, ...change },
              copies: [],
              wake: false,
            });
          }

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

    return [...new Map(rules.map((rule) => [JSON.stringify(rule.match), rule.match])).values()];
  };

  return { feature };
}

// v1 marks each text argument as free text, so no standing rule pins or reads it.
function collectTextArguments(tool: KnownTool): readonly string[] {
  const properties = z
    .record(z.string(), z.object({ type: z.unknown() }))
    .safeParse(tool.inputSchema['properties']);

  return properties.success
    ? Object.entries(properties.data).flatMap(([name, schema]) =>
        schema.type === 'string' ? [name] : [],
      )
    : [];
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

// What a listing changed, or null for a server's first listing and for one that changed nothing.
function pickChange(
  known: ReadonlyMap<string, KnownTool>,
  listing: z.infer<typeof LISTING>,
): ToolsChange | null {
  const before = new Map(
    [...known.values()]
      .filter((tool) => tool.server === listing.server)
      .map((tool) => [tool.name, tool]),
  );

  const now = new Set(listing.tools.map((tool) => tool.name));

  const added = listing.tools.filter((tool) => before.get(tool.name)?.isGone !== false);

  const changed = listing.tools.filter((tool) => {
    const old = before.get(tool.name);

    return old?.isGone === false && old.version !== JSON.stringify(tool);
  });

  const removed = [...before.values()].filter((tool) => !tool.isGone && !now.has(tool.name));

  return before.size === 0 || added.length + changed.length + removed.length === 0
    ? null
    : {
        added: added.map((tool) => tool.name),
        changed: changed.map((tool) => tool.name),
        removed: removed.map((tool) => tool.name),
      };
}
