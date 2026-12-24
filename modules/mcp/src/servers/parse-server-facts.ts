import { parseStored } from '@heynixie/kernel';
import type { ActionID } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import { z } from 'zod';
import type { MCP_KINDS } from '../constants.ts';
import type { ConnectedServer } from '../types.ts';

const addressSchema = z.object({
  url: z.string(),
  origin: z.string(),
  path: z.string(),
  within: z.string().nullable(),
});

const keySchema = z.object({ kind: z.literal('key'), keyRef: z.string() });

const signInSchema = z.object({
  kind: z.literal('sign-in'),
  clientID: z.string(),
  scopes: z.array(z.string()),

  // Whether the sign-in of before goes on.
  keepsSignIn: z.boolean(),
});

const factsSchema = z.object({
  name: z.string(),
  about: z.string().nullable(),

  // null for a server that an import brought.
  connectedBy: z.string().nullable(),
  address: addressSchema,
  access: z.discriminatedUnion('kind', [keySchema, signInSchema]),
});

type ParsedFacts = Pick<ConnectedServer, 'about' | 'access' | 'address' | 'coveredBy' | 'name'>;

// What a connect or a change says of the server. before is the server that a change found.
export function parseServerFacts(
  kind: typeof MCP_KINDS.changed | typeof MCP_KINDS.connected,
  payload: unknown,
  before: ConnectedServer | null,
): ParsedFacts {
  const facts = parseStored(kind, factsSchema, payload);
  const access = facts.access;
  const kept = before?.access.kind === 'sign-in' ? before.access : null;

  const shared = {
    name: facts.name,
    about: facts.about,
    address: facts.address,
    coveredBy: facts.connectedBy === null ? null : toTagged<ActionID>(facts.connectedBy),
  };

  if (access.kind === 'key') {
    return { ...shared, access };
  }

  const signIn = { kind: access.kind, clientID: access.clientID, scopes: access.scopes };

  return {
    ...shared,
    access:
      access.keepsSignIn && kept !== null
        ? { ...kept, ...signIn }
        : { ...signIn, site: null, begun: null, tokenRef: null, isEnded: false },
  };
}
