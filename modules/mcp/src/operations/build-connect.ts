import { RESERVED_NAMES, done, refuse } from '@heynixie/kernel';
import type { Operation, WiredRead } from '@heynixie/kernel';
import { isSecretInText } from '@heynixie/secrets';
import { z } from 'zod';
import { parseServerAddress } from '../address/parse-server-address.ts';
import { toServerAddress } from '../address/to-server-address.ts';
import { MCP_KINDS, SERVER_SUBJECT_TYPE } from '../constants.ts';
import type { ServerList } from '../servers/create-server-list.ts';
import type { Keys, MCPScope } from '../types.ts';

// The secrets service cuts a key out of what a server answers only from this length. It looks in the
// bytes, where a server can write a number in a form that reads as the key later, so a key can't be one.
const MIN_KEY_CHARS = 8;

const connectFields = z.strictObject({
  server: z
    .string()
    .regex(/^[a-z][a-z0-9]{0,31}$/u, 'use up to 32 lowercase letters and digits, a letter first')
    .describe('What to call the server, such as garden. Its tools are then named garden.<tool>.'),
  url: z.string().describe('The address of the server, such as https://garden.example/mcp.'),
  key: z
    .string()
    .trim()
    .min(MIN_KEY_CHARS)
    .regex(/^[!-~]+$/u, 'paste the key alone, with no space or line break in it')
    .regex(/[^\d.+eE-]/u, 'paste a key that has more in it than a number')
    .describe('The key or token to paste.'),
});

// The log keeps the name and the address, as typed and as nixie writes it, also when the check refuses
// them. It keeps no input that breaks the schema, so the schema is what refuses a key in either. It
// looks for the key first, so the user hears of that whatever else is wrong with the address.
const connectInput = connectFields.transform((input, ctx) => {
  // A URL loses its tabs and line breaks first, and then each part that a .. takes back.
  const typed = input.url.replaceAll(/[\t\n\r]/gu, '');
  const addresses = [typed, URL.parse(typed)?.href ?? ''];

  if (isSecretInText(input.key, input.server)) {
    ctx.addIssue({
      code: 'custom',
      path: ['server'],
      message: 'leave the key out of the name, because nixie keeps the name in its log',
    });
  }

  if (addresses.some((address) => isSecretInText(input.key, address, { isAddress: true }))) {
    ctx.addIssue({
      code: 'custom',
      path: ['url'],
      message: 'leave the key out of the address, because nixie keeps the address in its log',
    });

    return z.NEVER;
  }

  const parsed = parseServerAddress(input.url);

  if (parsed.kind === 'invalid') {
    ctx.addIssue({ code: 'custom', path: ['url'], message: parsed.reason });

    return z.NEVER;
  }

  return { ...input, url: parsed.url };
});

const connectOutput = z.object({ server: z.string(), state: z.literal('listing') });
const connectRefusal = z.object({ kind: z.literal('name-taken'), server: z.string() });

type Installed = ReturnType<WiredRead['readInstalled']>;

type ConnectInput = z.output<typeof connectInput>;

// Keeps the key with no request, and the tools are listed after. The server's place is in the
// contacts, so this action stands in for the user's answer when that listing goes there.
export function buildConnect(
  list: ServerList,
  keys: Keys,
): Operation<
  MCPScope,
  ConnectInput,
  z.output<typeof connectOutput>,
  z.output<typeof connectRefusal>
> {
  const isTaken = (name: string, installed: Installed) =>
    list.list().some((server) => server.name === name) || isUsedName(name, installed);

  return {
    description:
      'Connects an MCP server with a pasted key, so you can use its tools. They come once the server lists them. To change the key, disconnect the server and connect it again.',
    input: connectInput,
    output: connectOutput,
    refusal: connectRefusal,
    describeRefusal: (refusal) =>
      `nixie already has something called ${refusal.server}. Choose another name.`,
    secret: { input: ['key'] },
    check: (input, tx) =>
      isTaken(input.server, tx.wired.readInstalled())
        ? refuse({ kind: 'name-taken' as const, server: input.server })
        : undefined,
    impact: (input) => ({
      changesData: true,
      undoable: false,
      widensAccess: true,
      destinations: [],
      contacts: [toServerAddress(input.url).origin],
    }),
    describe: (input) => ({
      sentence: `Connect the server ${input.server}`,
      fields: [{ label: 'Address', value: input.url }],
    }),
    apply: async (tx, input) => {
      // Another connect can have taken the name while this one waited for an answer.
      if (isTaken(input.server, tx.wired.readInstalled())) {
        return refuse({ kind: 'name-taken' as const, server: input.server });
      }

      const address = toServerAddress(input.url);

      const kept = await keys.put(tx, {
        value: input.key,
        label: `the key of ${input.server}`,
        sites: {
          origins: [address.origin],
          paths: [address.path],
          methods: ['POST'],
          placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
        },
      });

      await tx.append({
        kind: MCP_KINDS.connected,
        subject: tx.newSubject(SERVER_SUBJECT_TYPE),
        copies: [],
        payload: {
          name: input.server,
          connectedBy: tx.action.id,
          address: { ...address },
          keyRef: kept.ref,
        },
      });

      return done({ server: input.server, state: 'listing' as const });
    },
  };
}

// Whether a part of nixie has the name, which every operation, subject type and piece of work starts
// with.
function isUsedName(name: string, installed: Installed): boolean {
  const used = [
    ...installed.operations.map((listed) => listed.operation),
    ...installed.subjectTypes,
    ...installed.works,
  ];

  return RESERVED_NAMES.has(name) || used.some((taken) => taken.startsWith(`${name}.`));
}
