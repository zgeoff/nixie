import type { OfferedTool } from '@heynixie/agent';
import {
  SendRefusedError,
  defineFeature,
  done,
  invalid,
  isUseAllowed,
  meaning,
  refuse,
} from '@heynixie/kernel';
import type { ReadTx, Scope, SubjectRef, UseLimit } from '@heynixie/kernel';
import { z } from 'zod';

interface PipesTables {
  pipes_tools: { tool_id: string; server: string; name: string; version: string; form: string };
}

const jsonObject = z.record(z.string(), z.json());

const formSchema = z.object({
  description: z.string(),
  inputSchema: jsonObject,
  isReadOnly: z.boolean(),
});

const listedTool = formSchema.extend({ id: z.string(), name: z.string(), version: z.string() });
const listedTools = z.array(listedTool);
const listingSchema = z.object({ server: z.string(), tools: listedTools });

export type PipesListing = z.input<typeof listingSchema>;

export type SendToServer = (tool: string, input: unknown) => Promise<string>;

// A stand-in for a feature that serves an outside server's tools: one operation, and rows that say
// which tools it stands for now.
export function createPipesFeature(send: SendToServer) {
  const kit = defineFeature<PipesTables>()({
    name: 'pipes',
    subjects: { tool: { shortIDPrefix: 'p' }, server: { shortIDPrefix: 'v' } },
    migrations: [
      {
        name: 'create-tools',
        up: (db) =>
          db.schema
            .createTable('pipes_tools')
            .addColumn('tool_id', 'text', (column) => column.primaryKey())
            .addColumn('server', 'text', (column) => column.notNull())
            .addColumn('name', 'text', (column) => column.notNull())
            .addColumn('version', 'text', (column) => column.notNull())
            .addColumn('form', 'text', (column) => column.notNull())
            .execute(),
      },
    ],
  });

  const run = kit.operation({
    description: "Runs a tool of one of the user's servers.",
    input: z.object({
      tool: meaning.id('pipes.tool'),
      input: jsonObject,
    }),
    content: [],
    output: z.object({ text: meaning.outsideText() }),
    refusal: z.object({ message: z.string() }),
    describeRefusal: (refused) => refused.message,
    effects: ['pipes.read', 'pipes.write'],

    check: async (input, tx) => {
      const tool = await readTool(tx, input.tool);

      if (tool === null) {
        return refuse({ message: 'that tool is not available' });
      }

      const parsed = z.fromJSONSchema(tool.form.inputSchema).safeParse(input.input);

      return parsed.success
        ? undefined
        : parsed.error.issues.map((issue) =>
            invalid(['input', ...issue.path.map(String)], issue.message),
          );
    },
    impact: async (input, tx) => {
      const tool = await readTool(tx, input.tool);

      const server = tool?.server ?? 'unknown';

      return {
        changesData: tool?.form.isReadOnly !== true,
        undoable: tool?.form.isReadOnly === true,
        widensAccess: false,
        destinations: [{ kind: 'server', id: server }],
        effects: [tool?.form.isReadOnly === true ? 'pipes.read' : 'pipes.write'],
        uses: listUsed(input.tool, server),
      };
    },
    describe: async (input, tx) => {
      const tool = await readTool(tx, input.tool);

      return {
        sentence: `Run ${tool?.name ?? 'a tool that is gone'} on ${tool?.server ?? 'its server'}`,
        fields: [{ label: 'Input', value: JSON.stringify(input.input) }],
        basis: tool?.version ?? 'gone',
      };
    },
    apply: async (tx, input) => {
      const tool = await readTool(tx, input.tool);

      return tool === null
        ? refuse({ message: 'that tool is not available' })
        : tx.send({ tool: input.tool, version: tool.version, input: input.input });
    },
    send: {
      intent: z.object({
        tool: z.string(),
        version: z.string(),
        input: jsonObject,
      }),
      retry: { kind: 'never' },
      waitMs: 30_000,
      attempt: async (intent, context) => {
        const tool = await context.read((tx) => readTool(tx, intent.tool));

        if (tool?.version !== intent.version) {
          throw new SendRefusedError(
            `${tool?.name ?? 'the tool'} changed while this call was starting, so nothing ran; call it again`,
          );
        }

        return send(tool.name, intent.input);
      },
      record: (_tx, _intent, outcome) => {
        const text = outcome.kind === 'done' ? outcome.sent : null;
        const result = text === null ? undefined : done({ text });

        return Promise.resolve(result);
      },
    },
  });

  const list = kit.operation({
    description: 'Keeps what a server lists.',
    input: listingSchema,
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
        kind: 'pipes.listed',
        subject: { type: 'pipes.server', id: input.server },
        clear: { listing: JSON.stringify(input) },
      });

      return done(null);
    },
  });

  const feature = kit.feature({
    operations: { 'pipes.run': run, 'pipes.list': list },
    projections: [
      kit.projection({
        name: 'tools',
        version: '1',
        kinds: ['pipes.listed'],
        reset: async (db) => {
          await db.deleteFrom('pipes_tools').execute();
        },
        apply: async (db, event) => {
          const listing = listingSchema.parse(JSON.parse(String(event.clear['listing'])));

          await db.deleteFrom('pipes_tools').where('server', '=', listing.server).execute();

          for (const { id, name, version, ...form } of listing.tools) {
            await db
              .insertInto('pipes_tools')
              .values({
                tool_id: id,
                server: listing.server,
                name,
                version,
                form: JSON.stringify(form),
              })
              .execute();
          }
        },
        forget: async () => {},
      }),
    ],
  });

  return {
    feature,

    // What pipes.run stands for now, for work under these limits.
    readTools: kit.readPort(
      async (tx, onlyUses: readonly UseLimit[]): Promise<readonly OfferedTool[]> => {
        const rows = await tx.db.selectFrom('pipes_tools').selectAll().orderBy('tool_id').execute();

        return rows
          .filter((row) =>
            listUsed(row.tool_id, row.server).every((used) => isUseAllowed(onlyUses, used)),
          )
          .map((row) => {
            const form = formSchema.parse(JSON.parse(row.form));

            return {
              name: `${row.server}_${row.name}`,
              description: form.description,
              inputSchema: form.inputSchema,
              fixed: { tool: row.tool_id },
              under: 'input',
            };
          });
      },
    ),
  };
}

interface PipesScope extends Scope {
  readonly name: 'pipes';
  readonly tables: PipesTables;
  readonly subjects: 'pipes.tool' | 'pipes.server';
}

async function readTool(tx: Pick<ReadTx<PipesScope>, 'db'>, id: string) {
  const row = await tx.db
    .selectFrom('pipes_tools')
    .selectAll()
    .where('tool_id', '=', id)
    .executeTakeFirst();

  return row === undefined
    ? null
    : {
        server: row.server,
        name: row.name,
        version: row.version,
        form: formSchema.parse(JSON.parse(row.form)),
      };
}

function listUsed(tool: string, server: string): readonly SubjectRef[] {
  return [
    { type: 'pipes.tool', id: tool },
    { type: 'pipes.server', id: server },
  ];
}
