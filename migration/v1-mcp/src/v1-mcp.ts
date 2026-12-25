import type { EventEnvelope, EventLog } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { mintImportShortIDs } from '@heynixie/kernel/import';
import { MCP_KINDS, SERVER_SHORT_ID_PREFIX, buildMCPImportEvents } from '@heynixie/mcp/import';
import type {
  ConversionReport,
  FeatureImporter,
  ImportReport,
  Mismatch,
  Refusal,
  StagedStore,
  V1Source,
} from '@heynixie/v1-import/extension';
import { z } from 'zod';
import { buildToolOverrides } from './build-tool-overrides.ts';
import { collectServerPlan } from './collect-server-plan.ts';
import type { ServerPlan } from './collect-server-plan.ts';
import { readV1Corrections } from './read-v1-corrections.ts';
import { readV1Descriptions } from './read-v1-descriptions.ts';
import { readV1Servers } from './read-v1-servers.ts';

export interface V1MCPOptions {
  // the config.yaml v1 started with, which holds your description of each server; null when none was
  // given
  readonly v1ConfigFile: string | null;

  // Whether a part of nixie has the name, which a server can't share.
  readonly isUsedName: (name: string) => boolean;
}

// Connects each server that v1 had added, with its address, its client and its scopes. No token comes
// along, because a sign-in in v2 comes back to another address, so you sign in to each again.
export function v1MCP(options: V1MCPOptions): FeatureImporter {
  return {
    name: 'mcp',
    tables: ['mcp_servers'],
    check: (source) => Promise.resolve(readRefusals(source)),
    run: (source, target) => runServerImport(source, target, options),
    convert: (source) => readPending(source, options),
    verify: (source, target) => readMismatches(source, target, options),
  };
}

function readRefusals(source: V1Source): readonly Refusal[] {
  try {
    readV1Servers(source);
    readV1Corrections(source);

    return [];
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);

    return [
      {
        code: 'source-damaged',
        detail: `v1's MCP servers and your corrections of their tools can't be read: ${detail}. Restore the v1 data from a backup taken by v1, and import again.`,
      },
    ];
  }
}

async function runServerImport(
  source: V1Source,
  target: StagedStore,
  options: V1MCPOptions,
): Promise<ImportReport> {
  const plan = await readPlan(source, options);

  const written = await target.write(async (tx, log) => {
    const newShortID = await mintImportShortIDs(tx, log, {
      prefix: SERVER_SHORT_ID_PREFIX,
      count: plan.servers.length,
      ids: { bytes: (count) => crypto.getRandomValues(new Uint8Array(count)) },
    });

    const events = buildEvents(plan, target.actors.ownerID, newShortID);

    return { events, result: await importEvents(tx, log, events.records) };
  });

  if (written.result.kind === 'refused') {
    throw new Error(
      `the event log refused an imported MCP server (${written.result.reason}): ${written.result.detail}`,
    );
  }

  const leftOut = [...plan.leftOut, ...written.events.leftOut];

  return {
    counts: { 'mcp.servers': written.events.records.length },
    accounted: {
      mcp_servers: {
        kind: 'rows',
        imported: written.events.records.length,
        skipped: leftOut.length,
        pending: 0,
        unrepresentable: 0,
      },
    },
    excluded: leftOut.map((server) => ({
      table: 'mcp_servers',
      rows: 1,
      reason: `${server.name}: ${server.reason}`,
    })),
  };
}

async function readPlan(source: V1Source, options: V1MCPOptions): Promise<ServerPlan> {
  const descriptions = await readV1Descriptions(options.v1ConfigFile);

  return collectServerPlan(readV1Servers(source), {
    descriptions,
    isUsedName: options.isUsedName,
    headAtMs: source.head.recordedAtMs,
  });
}

function buildEvents(plan: ServerPlan, ownerID: string, newShortID: () => string) {
  return buildMCPImportEvents(
    plan.servers.map((server) => ({
      ...server,
      serverID: crypto.randomUUID(),
      shortID: newShortID(),
      actorID: ownerID,
    })),
    () => crypto.randomUUID(),
  );
}

// What waits for you, because no import can do it: a sign-in to each server that came over, and your
// corrections of their tools, which live in your settings file.
async function readPending(source: V1Source, options: V1MCPOptions): Promise<ConversionReport> {
  const plan = await readPlan(source, options);

  const events = buildEvents(plan, '', () => SERVER_SHORT_ID_PREFIX);

  const leftOut = new Set(events.leftOut.map((server) => server.name));

  const names = plan.servers.map((server) => server.name).filter((name) => !leftOut.has(name));
  const overrides = buildToolOverrides(readV1Corrections(source), names);

  return {
    applied: [],
    pending: [
      ...names.map((name) => ({
        what: `mcp.sign-in.${name}`,
        detail:
          "add nixie's return address, which the Servers page shows, to the client that you registered on the server, then sign in on that page",
      })),
      ...(options.v1ConfigFile === null && names.length > 0
        ? [
            {
              what: 'mcp.description',
              detail:
                "v1 kept your description of each server in its config file, and this import had none. Add each on the Servers page, or import again with v1's config file",
            },
          ]
        : []),
      ...(overrides === null
        ? []
        : [
            {
              what: 'mcp_tool_overrides',
              detail: `paste this into your settings file, and write the kind of place, such as address, in place of each null:\n${Bun.YAML.stringify({ mcp_tool_overrides: overrides }, null, 2)}`,
            },
          ]),
    ],
    unrepresentable: [],
  };
}

// Holds the store to one server for each that the plan brings, with everything the plan says of it.
async function readMismatches(
  source: V1Source,
  target: StagedStore,
  options: V1MCPOptions,
): Promise<readonly Mismatch[]> {
  const plan = await readPlan(source, options);

  const events = buildEvents(plan, target.actors.ownerID, () => SERVER_SHORT_ID_PREFIX);

  const expected = events.records.flatMap((record) =>
    record.content.kind === 'present' ? [record.content.payload] : [],
  );

  const stored = await target.read(async (tx, log) => {
    const connected = await readConnected(tx, log);

    const eventIDs = connected.map((event) => event.eventID);

    const payloads = await log.readPayloads(tx, eventIDs);

    return [...payloads.values()].flatMap((read) =>
      read.kind === 'present' ? [read.payload] : [],
    );
  });

  // Each server as often as the plan or the store has it, so one that is there twice shows.
  const names = new Set([...expected, ...stored].map((payload) => parseName(payload)));

  return [...names]
    .filter((name) => {
      const isNamed = (payload: unknown) => parseName(payload) === name;

      return !Bun.deepEquals(
        expected.filter((payload) => isNamed(payload)),
        stored.filter((payload) => isNamed(payload)),
      );
    })
    .map((name) => ({
      what: `MCP server ${name}`,
      detail: 'what the store holds of it differs from what v1 held',
    }));
}

const PAGE_SIZE = 500;

async function readConnected(
  tx: Parameters<EventLog['read']>[0],
  log: EventLog,
): Promise<readonly EventEnvelope[]> {
  const connected: EventEnvelope[] = [];
  let afterSeq = 0;

  for (;;) {
    const page = await log.read(tx, { afterSeq, limit: PAGE_SIZE });

    const last = page.at(-1);

    if (last === undefined) {
      return connected;
    }

    connected.push(...page.filter((event) => event.kind === MCP_KINDS.connected));

    afterSeq = last.seq;
  }
}

const namedSchema = z.object({ name: z.string() });

function parseName(payload: unknown): string {
  return namedSchema.parse(payload).name;
}
