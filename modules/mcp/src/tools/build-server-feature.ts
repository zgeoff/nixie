import type { Files } from '@heynixie/files';
import { SendRefusedError, defineFeature, done, field, refuse } from '@heynixie/kernel';
import type { Clock, Feature, JsonObject, JsonValue, Operation, Scope } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';
import { z } from 'zod';
import { toServerContact } from '../address/to-server-contact.ts';
import { addLeftOutLine } from '../call/add-left-out-line.ts';
import type { Picture } from '../call/build-reply.ts';
import type { PictureType } from '../call/pick-picture-type.ts';
import { SERVER_SUBJECT_TYPE } from '../constants.ts';
import { withLimit } from '../limit/with-limit.ts';
import { jsonObjectSchema } from '../schema/json-object-schema.ts';
import { buildServerLine } from '../servers/build-server-line.ts';
import type { ServerTrouble } from '../servers/find-trouble.ts';
import type { ConnectedServer, ListedTool, MCPLimits, SignIns } from '../types.ts';
import { callTool } from '../wire/call-tool.ts';
import { buildToolVersion } from './build-tool-version.ts';
import { collectTextArguments } from './collect-text-arguments.ts';
import { toInputSchema } from './to-input-schema.ts';
import { toOutputSchema } from './to-output-schema.ts';

export interface ServerFeatureParts {
  readonly signIns: Pick<SignIns, 'seal'>;
  readonly files: Pick<Files, 'save' | 'stage'>;
  readonly clock: Clock;
  readonly limits: MCPLimits;

  // Why the server takes no call now, or null.
  readonly findTrouble: (serverID: string) => ServerTrouble | null;
}

// One connected server as a feature, whose operations are its tools.
export function buildServerFeature(server: ConnectedServer, parts: ServerFeatureParts): Feature {
  const kit = defineFeature<object>()({ name: server.name, subjects: {}, migrations: [] });

  const operations = (server.listing?.tools ?? []).flatMap((tool) => {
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

const CALL_LIMIT_MS = 60_000;

// Past the limit, so the caller hears that no answer came.
const CALL_WAIT_MS = CALL_LIMIT_MS + 5000;

const intentSchema = z.object({
  // The tool as the user's rules and their yes were about it.
  version: z.string(),
  input: jsonObjectSchema,
  actionID: z.string(),
});

const refusalSchema = z.object({
  kind: z.literal('unavailable'),
  why: z.enum(['needs-sign-in', 'unreachable']),
  nextTryAtMs: field.time().nullable(),
});

interface ServerScope extends Scope {
  readonly tables: object;
  readonly subjects: never;
}

interface ToolOutput {
  readonly text: string;
  readonly data?: JsonValue | undefined;
  readonly pictures: string[];
}

interface SentReply {
  readonly text: string;
  readonly data?: JsonValue;

  // The pictures that wait to be saved.
  readonly staged: readonly string[];
}

function buildTool(
  server: ConnectedServer,
  tool: ListedTool,
  input: z.ZodType<JsonObject>,
  parts: ServerFeatureParts,
): Operation<
  ServerScope,
  JsonObject,
  ToolOutput,
  z.output<typeof refusalSchema>,
  undefined,
  z.output<typeof intentSchema>,
  SentReply
> {
  const version = buildToolVersion(server, tool);
  const data = tool.outputSchema === null ? null : toOutputSchema(tool.outputSchema);

  return {
    ...buildFacts(server, tool, version),
    input,
    output: buildOutputSchema(data),
    refusal: refusalSchema,
    describeRefusal: (refusal: z.output<typeof refusalSchema>) =>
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
    apply: (tx, given) => tx.send({ version, input: given, actionID: tx.action.id }),
    send: {
      intent: intentSchema,

      // Nobody can tell whether a server does the same thing twice, so a call goes once.
      retry: { kind: 'never' },
      waitMs: CALL_WAIT_MS,

      // The kernel's own limit starts again with each byte, so the attempt keeps one over the whole call.
      timeLimitMs: CALL_WAIT_MS,
      attempt: async (intent, context) => {
        // What the server says of the tool, or where the server is, can have changed by now, and
        // nobody allowed a call to that.
        if (intent.version !== version) {
          throw new SendRefusedError(
            `${server.name}.${tool.name} changed since this call was made, so make it again`,
            { changed: 'nothing' },
          );
        }

        const line = buildServerLine(server, context.network, parts.signIns);

        const reply = await withLimit(
          {
            clock: parts.clock,
            limitMs: CALL_LIMIT_MS,
            signal: context.signal,
            reason: 'the server took more than 60 seconds to answer',
          },
          (signal) =>
            callTool(line, {
              tool: tool.name,
              input: intent.input,
              protocol: server.listing?.protocol ?? 'current',
              data,
              textChars: parts.limits.textChars,
              signal,
            }),
        );

        const staged: string[] = [];

        for (const [index, picture] of reply.pictures.entries()) {
          const name = buildPictureName(tool.name, index, picture);

          // The tool has done its work by now, so a picture that nixie can't store costs only itself.
          const one = await toSettledResult(
            parts.files.stage(
              { name, mediaType: picture.mediaType, bytes: picture.bytes },
              context,
            ),
          );

          if (one.status === 'fulfilled') {
            staged.push(one.value.staged);
          }
        }

        const lost = reply.pictures.length - staged.length;

        return {
          text: addLeftOutLine(reply.text, reply.leftOut + lost),
          ...(reply.data === undefined ? {} : { data: reply.data }),
          staged,
        };
      },
      record: (tx, intent, outcome) => {
        const sent = outcome.kind === 'done' ? outcome.sent : null;

        return sent === null
          ? Promise.resolve()
          : writeReply(parts.files, tx.wired, intent.actionID, sent);
      },
    },
  };
}

function buildFacts(server: ConnectedServer, tool: ListedTool, version: string) {
  return {
    description: tool.description,

    // A rule may read every argument but these, such as a number.
    content: collectTextArguments(tool.inputSchema),
    impact: () => ({
      changesData: !tool.isReadOnly,
      undoable: tool.isUndoable,
      widensAccess: false,

      // The server alone, so one rule for it covers the call. A block of its site catches the contact.
      destinations: [{ kind: 'server', id: server.name }],
      contacts: [toServerContact(server.address)],
      uses: [{ type: SERVER_SUBJECT_TYPE, id: server.id }],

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
      basis: version,
    }),
  };
}

function toText(value: JsonValue): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function buildOutputSchema(data: z.ZodType<JsonValue> | null): z.ZodType<ToolOutput> {
  const shared = {
    text: field.outsideText(),
    pictures: z.array(field.file({ isShown: true })),
  };

  return data === null ? z.object(shared) : z.object({ ...shared, data });
}

const EXTENSIONS: Readonly<Record<PictureType, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

function buildPictureName(toolName: string, index: number, picture: Picture): string {
  return `${toolName}-${index + 1}.${EXTENSIONS[picture.mediaType]}`;
}

// Keeps the pictures with the call, so forgetting the call forgets them.
async function writeReply(
  files: Pick<Files, 'save'>,
  wired: Parameters<Files['save']>[0],
  actionID: string,
  sent: SentReply,
) {
  const pictures: string[] = [];

  for (const staged of sent.staged) {
    const saved = await files.save(
      wired,
      { staged },
      { copies: [{ type: 'kernel.action', id: actionID }] },
    );

    pictures.push(saved.id);
  }

  return done({
    text: sent.text,
    ...(sent.data === undefined ? {} : { data: sent.data }),
    pictures,
  });
}
