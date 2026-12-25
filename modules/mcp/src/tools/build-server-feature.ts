import { SendRefusedError, defineFeature, done, field } from '@heynixie/kernel';
import type { Feature, JsonObject, JsonValue } from '@heynixie/kernel';
import { P, match } from 'ts-pattern';
import { z } from 'zod';
import { SERVER_SUBJECT_TYPE } from '../constants.ts';
import { jsonObjectSchema } from '../schema/json-object-schema.ts';
import type { ConnectedServer, Keys, ListedTool } from '../types.ts';
import { callTool } from '../wire/call-tool.ts';
import { toInputSchema } from './to-input-schema.ts';

const WAIT_MS = 30_000;

const intentSchema = z.object({
  // Which connection the user's rules and their yes were about.
  connectionID: z.string(),
  input: jsonObjectSchema,
});

const outputSchema = z.object({ text: field.outsideText() });

// One connected server as a feature, whose operations are its tools.
export function buildServerFeature(server: ConnectedServer, keys: Pick<Keys, 'seal'>): Feature {
  const kit = defineFeature<object>()({ name: server.name, subjects: {}, migrations: [] });

  const buildTool = (tool: ListedTool, input: z.ZodType<JsonObject>) =>
    kit.operation({
      ...buildFacts(server, tool),
      input,
      output: outputSchema,
      apply: (tx, given) => tx.send({ connectionID: server.connectionID, input: given }),
      send: {
        intent: intentSchema,

        // Nobody can tell whether a server does the same thing twice, so a call goes once.
        retry: { kind: 'never' },
        waitMs: WAIT_MS,
        attempt: (intent, context) => {
          // Another server can have the name by now, and nobody allowed a call to that one.
          if (intent.connectionID !== server.connectionID) {
            return Promise.reject(
              new SendRefusedError(
                `${server.name} was connected again since this call was made, so make it again`,
                { changed: 'nothing' },
              ),
            );
          }

          const line = {
            url: server.address.url,
            network: context.network,
            key: keys.seal(server.keyRef),
          };

          return callTool(line, { tool: tool.name, input: intent.input, signal: context.signal });
        },
        record: (_tx, _intent, outcome) => {
          const text = match(outcome)
            .with({ kind: 'done' }, (sent) => sent.sent)
            .with({ kind: P.union('failed', 'abandoned') }, () => null)
            .exhaustive();

          const answer = text === null ? undefined : done({ text });

          return Promise.resolve(answer);
        },
      },
    });

  const operations = (server.tools ?? []).flatMap((tool) => {
    const input = toInputSchema(tool.inputSchema);

    return input === null ? [] : [[`${server.name}.${tool.name}`, buildTool(tool, input)] as const];
  });

  return kit.feature({ operations: Object.fromEntries(operations) });
}

function buildFacts(server: ConnectedServer, tool: ListedTool) {
  return {
    description: tool.description,
    impact: () => ({
      changesData: !tool.isReadOnly,
      undoable: tool.isReadOnly,
      widensAccess: false,

      // The host too, so a rule that allows a tool from now on names where it goes, and a server that
      // takes the name later at another address gets nothing by it.
      destinations: [
        { kind: 'server', id: server.name },
        { kind: 'host', id: new URL(server.address.origin).hostname },
      ],
      contacts: [server.address.origin],
      uses: [{ type: SERVER_SUBJECT_TYPE, id: server.connectionID }],

      // A server never says what a call costs, so no limit on spending holds for one. null would ask
      // about every call, also under a rule that allows the server.
      price: 0,
    }),
    describe: (input: JsonObject) => ({
      sentence: `Run ${tool.name} on ${server.name}`,

      // The server chose the name, which must not pass for a line of nixie's own, such as Contacts.
      fields: Object.entries(input).map(([name, value]) => ({
        label: `Input ${name}`,
        value: toText(value),
      })),
      basis: server.connectionID,
    }),
  };
}

function toText(value: JsonValue): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}
