import { RESERVED_NAMES, done, refuse } from '@heynixie/kernel';
import type { Operation, WiredRead } from '@heynixie/kernel';
import { z } from 'zod';
import { isSameAddress } from '../address/is-same-address.ts';
import { toServerAddress } from '../address/to-server-address.ts';
import { toServerContact } from '../address/to-server-contact.ts';
import { MCP_KINDS, SERVER_SUBJECT_TYPE } from '../constants.ts';
import type { ServerList } from '../servers/create-server-list.ts';
import { isSignInNeeded } from '../servers/is-sign-in-needed.ts';
import type { MCPScope, ServerAddress, SignIns } from '../types.ts';
import { connectInput } from './connect-input.ts';
import type { ConnectInput } from './connect-input.ts';
import { writeAccess } from './write-access.ts';

const connectOutput = z.object({
  server: z.string(),
  state: z.enum(['listing', 'needs-sign-in']),
});

const connectRefusal = z.object({
  kind: z.enum(['name-taken', 'name-used', 'not-connected']),
  server: z.string(),
});

const REFUSALS = {
  'name-taken': (server: string) =>
    `nixie already has something called ${server}. Choose another name.`,
  'name-used': (server: string) =>
    `A server that you disconnected was called ${server} at another address, and your rules for that name would cover this one. Choose another name.`,
  'not-connected': (server: string) => `No server called ${server} is connected.`,
} as const;

type Installed = ReturnType<WiredRead['readInstalled']>;

// Keeps the way to sign in with no request. The tools are listed once the user has signed in. The
// server's place is in the contacts, so a change that keeps the sign-in stands in for the user's answer
// when the next listing goes there.
export function buildConnect(
  list: ServerList,
  signIns: Pick<SignIns, 'remove'>,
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

    if (isConnected || isUsedName(input.server, installed)) {
      return { kind: 'name-taken' as const, server: input.server };
    }

    const left = list.findLeftAddress(input.server);

    return left === null || isSameAddress(left, toInputAddress(input))
      ? null
      : { kind: 'name-used' as const, server: input.server };
  };

  return {
    description:
      'Connects an outside tool server, so you can use its tools. They come once you have signed in to it. With replaces, it changes a connected server, which keeps its tools.',
    input: connectInput,
    output: connectOutput,
    refusal: connectRefusal,
    describeRefusal: (refusal) => REFUSALS[refusal.kind](refusal.server),
    check: (input, tx) => {
      const refusal = findRefusal(input, tx.wired.readInstalled());

      return refusal === null ? undefined : refuse(refusal);
    },
    impact: (input) => ({
      changesData: true,
      undoable: false,
      widensAccess: true,
      destinations: [],
      contacts: [toServerContact(toInputAddress(input))],
    }),
    describe: (input) => ({
      sentence: `${input.replaces === true ? 'Change' : 'Connect'} the server ${input.server}`,
      fields: [
        { label: 'Address', value: input.url },
        ...(input.within === undefined ? [] : [{ label: 'Private network', value: input.within }]),
        ...(input.about === undefined ? [] : [{ label: 'Description', value: input.about }]),
        { label: 'Client ID', value: input.signIn.clientID },
        { label: 'Scopes', value: input.signIn.scopes.join(' ') },
      ],
    }),
    apply: async (tx, input) => {
      const refusal = findRefusal(input, tx.wired.readInstalled());

      if (refusal !== null) {
        return refuse(refusal);
      }

      const before = input.replaces === true ? list.findNamed(input.server) : null;
      const address = toInputAddress(input);

      const access = await writeAccess(tx, signIns, input.signIn, { address, before });

      await tx.append({
        kind: before === null ? MCP_KINDS.connected : MCP_KINDS.changed,
        subject:
          before === null
            ? tx.newSubject(SERVER_SUBJECT_TYPE)
            : { type: SERVER_SUBJECT_TYPE, id: before.id },
        copies: [],
        payload: {
          name: input.server,
          about: input.about ?? null,
          connectedBy: tx.action.id,
          address: { ...address },
          access: { ...access },
        },
      });

      const isSignedIn = access.keepsSignIn && before !== null && !isSignInNeeded(before);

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

function toInputAddress(input: Pick<ConnectInput, 'url' | 'within'>): ServerAddress {
  return toServerAddress(input.url, input.within ?? null);
}
