import { defineFeature, field, refuse } from '@heynixie/kernel';
import type { Feature, JsonObject, JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { toServerContact } from '../address/to-server-contact.ts';
import { buildToolSend } from '../call/build-tool-send.ts';
import { pickChangeSince } from '../call/pick-change-since.ts';
import type { CallParts, ServerOperation, ToolOutput, Unavailable } from '../call/types.ts';
import { SERVER_SUBJECT_TYPE } from '../constants.ts';
import { buildCorrectedFacts } from '../corrections/build-corrected-facts.ts';
import { unavailableSchema } from '../schema/unavailable-schema.ts';
import type { ConnectedServer, OfferedTool } from '../types.ts';
import { buildCanonicalJSON } from './build-canonical-json.ts';
import { buildInputFields } from './build-input-fields.ts';
import { buildToolVersion } from './build-tool-version.ts';
import { collectTextArguments } from './collect-text-arguments.ts';
import { toInputSchema } from './to-input-schema.ts';
import { toOutputSchema } from './to-output-schema.ts';

// One connected server as a feature, whose operations are its tools.
export function buildServerFeature(server: ConnectedServer, parts: CallParts): Feature {
  const kit = defineFeature<object>()({ name: server.name, subjects: {}, migrations: [] });

  const operations = parts.pickOffer(server).tools.flatMap((tool) => {
    const input = toInputSchema(tool.inputSchema);

    return input === null
      ? []
      : [
          [
            `${server.name}.${tool.name}`,
            kit.operation(buildTool(server, tool, input, parts)),
          ] as const,
        ];
  });

  return kit.feature({
    ...(server.about === null ? {} : { about: server.about }),
    operations: Object.fromEntries(operations),
  });
}

function buildTool(
  server: ConnectedServer,
  tool: OfferedTool,
  input: z.ZodType<JsonObject>,
  parts: CallParts,
): ServerOperation {
  const version = buildToolVersion(server, tool);
  const data = tool.outputSchema === null ? null : toOutputSchema(tool.outputSchema);

  return {
    ...buildFacts(server, tool),
    input,
    output: buildOutputSchema(data),
    refusal: unavailableSchema,
    describeRefusal: (refusal: Unavailable) =>
      refusal.why === 'needs-sign-in'
        ? `You need to sign in to ${server.name} first, on the Servers page.`
        : `nixie can't reach ${server.name} now, and keeps trying.`,
    check: () => {
      const trouble = parts.findTrouble(server.id);

      return trouble === null
        ? undefined
        : refuse({
            kind: 'unavailable' as const,
            why: trouble.why,
            nextTryAtMs: trouble.nextTryAtMs,
          });
    },
    apply: (tx, given) => {
      const current = parts.findServer(server.id);

      return tx.send({
        version,
        changed:
          current === null ? null : pickChangeSince(current, tool.name, tx.action.startedSeq),
        input: given,
        actionID: tx.action.id,
      });
    },
    send: buildToolSend(server, tool, parts),
  };
}

function buildFacts(server: ConnectedServer, tool: OfferedTool) {
  return {
    description: tool.description,

    // A rule may read every argument but these, such as a number.
    content: tool.correction?.content ?? collectTextArguments(tool.inputSchema),
    impact: (input: JsonObject) => {
      const corrected = buildCorrectedFacts(tool.correction, input);

      return {
        changesData: !tool.isReadOnly,
        undoable: tool.isUndoable,
        widensAccess: false,

        // One rule for the server covers a call that has no recipient beside it. A block of its site
        // catches the contact.
        destinations: [{ kind: 'server', id: server.name }, ...corrected.recipients],
        contacts: [toServerContact(server.address)],
        uses: [{ type: SERVER_SUBJECT_TYPE, id: server.id }],
        price: corrected.price,
      };
    },
    describe: (input: JsonObject) => ({
      sentence: `Run ${tool.name} on ${server.name}`,
      fields: buildInputFields(input),

      // It leaves the tool out, because an attempt tells the user what the server changed of it and asks
      // again. A stale card would ask once more without saying what changed.
      basis: buildCanonicalJSON([
        server.id,
        { ...server.address },
        tool.correction === null ? null : { ...tool.correction },
      ]),
    }),
  };
}

function buildOutputSchema(data: z.ZodType<JsonValue> | null): z.ZodType<ToolOutput> {
  const shared = {
    text: field.outsideText(),
    pictures: z.array(field.file({ isShown: true })),
  };

  return data === null ? z.object(shared) : z.object({ ...shared, data: data.optional() });
}
