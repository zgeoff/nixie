import { RESERVED_NAMES, done, invalid, refuse } from '@heynixie/kernel';
import type { Operation, WiredRead } from '@heynixie/kernel';
import { z } from 'zod';
import { toServerAddress } from '../address/to-server-address.ts';
import { toServerContact } from '../address/to-server-contact.ts';
import { MCP_KINDS, SERVER_SUBJECT_TYPE } from '../constants.ts';
import type { ServerList } from '../servers/create-server-list.ts';
import { isSignInNeeded } from '../servers/is-sign-in-needed.ts';
import type { MCPScope } from '../types.ts';
import { connectInput } from './connect-input.ts';
import type { ConnectInput } from './connect-input.ts';
import { writeAccess } from './write-access.ts';
import type { AccessParts } from './write-access.ts';

const connectOutput = z.object({
  server: z.string(),
  state: z.enum(['listing', 'needs-sign-in']),
});

const connectRefusal = z.object({
  kind: z.enum(['name-taken', 'not-connected', 'needs-a-key']),
  server: z.string(),
});

const REFUSALS = {
  'name-taken': (server: string) =>
    `nixie already has something called ${server}. Choose another name.`,
  'not-connected': (server: string) => `No server called ${server} is connected.`,
  'needs-a-key': (server: string) =>
    `${server} was changed meanwhile, and has no key for this address. Paste one.`,
} as const;

type Installed = ReturnType<WiredRead['readInstalled']>;

// Keeps the key or the way to sign in with no request, and the tools are listed after. The server's
// place is in the contacts, so this action stands in for the user's answer when that listing goes there.
export function buildConnect(
  list: ServerList,
  parts: AccessParts,
): Operation<
  MCPScope,
  ConnectInput,
  z.output<typeof connectOutput>,
  z.output<typeof connectRefusal>
> {
  // Another connect can have taken the name, or a disconnect freed it, while this one waited.
  const findRefusal = (input: ConnectInput, installed: Installed) => {
    const isConnected = list.findNamed(input.server) !== null;

    if (input.replaces === true) {
      return isConnected ? null : { kind: 'not-connected' as const, server: input.server };
    }

    return isConnected || isUsedName(input.server, installed)
      ? { kind: 'name-taken' as const, server: input.server }
      : null;
  };

  return {
    description:
      'Connects an outside tool server, so you can use its tools. They come once the server lists them. With replaces, it changes a connected server, which keeps its tools.',
    input: connectInput,
    output: connectOutput,
    refusal: connectRefusal,
    describeRefusal: (refusal) => REFUSALS[refusal.kind](refusal.server),
    secret: { input: ['key'] },
    check: (input, tx) => {
      const refusal = findRefusal(input, tx.wired.readInstalled());

      if (refusal !== null) {
        return refuse(refusal);
      }

      return isKeyMissing(list, input)
        ? invalid('key', 'paste a key, because the server has none for this address')
        : undefined;
    },
    impact: (input) => ({
      changesData: true,
      undoable: false,
      widensAccess: true,
      destinations: [],
      contacts: [toServerContact(toServerAddress(input.url, input.within ?? null))],
    }),
    describe: (input) => ({
      sentence: `${input.replaces === true ? 'Change' : 'Connect'} the server ${input.server}`,
      fields: [
        { label: 'Address', value: input.url },
        ...(input.within === undefined ? [] : [{ label: 'Private network', value: input.within }]),
        ...(input.about === undefined ? [] : [{ label: 'Description', value: input.about }]),
        ...(input.signIn === undefined
          ? []
          : [
              { label: 'Client ID', value: input.signIn.clientID },
              { label: 'Scopes', value: input.signIn.scopes.join(' ') },
            ]),
      ],
    }),
    apply: async (tx, input) => {
      const refusal = findRefusal(input, tx.wired.readInstalled());

      if (refusal !== null) {
        return refuse(refusal);
      }

      // Another change can have taken the key away while this one waited.
      if (isKeyMissing(list, input)) {
        return refuse({ kind: 'needs-a-key' as const, server: input.server });
      }

      const before = input.replaces === true ? list.findNamed(input.server) : null;
      const address = toServerAddress(input.url, input.within ?? null);

      const access = await writeAccess(tx, parts, input, { address, before });

      await tx.append({
        kind: before === null ? MCP_KINDS.connected : MCP_KINDS.changed,
        subject:
          before === null
            ? tx.newSubject(SERVER_SUBJECT_TYPE)
            : { type: SERVER_SUBJECT_TYPE, id: before.id },
        payload: {
          name: input.server,
          about: input.about ?? null,
          connectedBy: tx.action.id,
          address: { ...address },
          access,
        },
      });

      const isSignedIn =
        access.kind === 'key' || (access.keepsSignIn && before !== null && !isSignInNeeded(before));

      return done({
        server: input.server,
        state: isSignedIn ? ('listing' as const) : ('needs-sign-in' as const),
      });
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

// Whether a change gives no key, and the server that it names has none for the address that it gives.
function isKeyMissing(list: ServerList, input: ConnectInput): boolean {
  const before = list.findNamed(input.server);

  const hasKey =
    before?.access.kind === 'key' &&
    before.address.url === input.url &&
    before.address.within === (input.within ?? null);

  return input.key === undefined && input.signIn === undefined && !hasKey;
}
