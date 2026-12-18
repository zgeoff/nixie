import { SendHeldError, defineFeature, done, field } from '@heynixie/kernel';
import type { WiredPort, WiredReadPort } from '@heynixie/kernel';
import { z } from 'zod';
import { toInputSchema } from './to-input-schema.ts';
import type { McpClient, ServerTool } from './types.ts';

export interface ServerOptions {
  // What the user calls the server, such as garden.
  readonly name: string;
  readonly tools: readonly ServerTool[];
  readonly client: McpClient;

  // Where MCP keeps the state a server wants back with the user's answers, by the send that asked.
  readonly asks: {
    readonly read: WiredReadPort<[callID: string], string | null>;
    readonly write: WiredPort<[callID: string, requestState: string], void>;
  };
}

const jsonObject = z.record(z.string(), z.json());
const ANSWER = z.object({ text: field.outsideText() });

// A server as a feature of its own: each of its tools is an operation, such as garden.dig.
export function buildServerFeature(options: ServerOptions) {
  const kit = defineFeature<object>()({ name: options.name, subjects: {}, migrations: [] });

  const buildTool = (tool: ServerTool, input: z.ZodType<Record<string, z.core.util.JSONType>>) => {
    const hints = tool.annotations ?? {};
    const isReadOnly = hints.readOnlyHint === true;

    return kit.operation({
      description: tool.description,
      input,
      content: collectTextArguments(tool),
      output: ANSWER,
      impact: () => ({
        changesData: !isReadOnly,
        undoable: isReadOnly || hints.destructiveHint === false,
        widensAccess: false,
        destinations: [{ kind: 'server', id: options.name }],
      }),
      describe: (given) => ({
        sentence: `Run ${tool.name} on ${options.name}`,
        fields: [{ label: 'Input', value: JSON.stringify(given) }],
        basis: JSON.stringify(tool),
      }),
      apply: (tx, given) => tx.send(given),
      send: {
        intent: jsonObject,
        retry: { kind: isReadOnly || hints.idempotentHint === true ? 'repeatable' : 'never' },
        waitMs: 30_000,
        attempt: async (intent, context) => {
          const requestState =
            context.given === null
              ? null
              : await context.read((tx) => options.asks.read(tx.wired, context.key));

          const reply = await options.client.callTool({
            server: options.name,
            tool: tool.name,
            input: intent,
            answered:
              requestState === null ? null : { requestState, inputResponses: context.given },
          });

          if (reply.kind === 'complete') {
            return reply.text;
          }

          await context.write((tx) =>
            options.asks.write(tx.wired, context.key, reply.requestState),
          );

          throw new SendHeldError(`${options.name} asks: ${reply.message}`, {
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

  const operations = options.tools.flatMap((tool) => {
    const input = toInputSchema(tool.inputSchema);

    return input === null
      ? []
      : [[`${options.name}.${tool.name}`, buildTool(tool, input)] as const];
  });

  return kit.feature({ operations: Object.fromEntries(operations) });
}

// v1 marks each text argument as free text, so no standing rule pins or reads it.
function collectTextArguments(tool: ServerTool): readonly string[] {
  const properties = z
    .record(z.string(), z.object({ type: z.unknown() }))
    .safeParse(tool.inputSchema['properties']);

  return properties.success
    ? Object.entries(properties.data).flatMap(([name, schema]) =>
        schema.type === 'string' ? [name] : [],
      )
    : [];
}
