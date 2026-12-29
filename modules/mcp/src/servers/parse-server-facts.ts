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

const accessSchema = z.object({
  clientID: z.string(),
  scopes: z.array(z.string()),

  // Whether the sign-in of before goes on.
  keepsSignIn: z.boolean(),
});

const keySchema = z.object({ keyRef: z.string() });

const factsSchema = z.object({
  name: z.string(),
  about: z.string().nullable(),

  // null for a server that an import brought.
  connectedBy: z.string().nullable(),
  address: addressSchema,
  access: z.union([keySchema, accessSchema]),
});

type ParsedFacts = Pick<ConnectedServer, 'about' | 'access' | 'address' | 'coveredBy' | 'name'>;

// What a connect or a change says of the server. before is the server that a change found.
export function parseServerFacts(
  kind: typeof MCP_KINDS.changed | typeof MCP_KINDS.connected,
  payload: unknown,
  before: ConnectedServer | null,
): ParsedFacts {
  const facts = parseStored(kind, factsSchema, payload);

  return {
    name: facts.name,
    about: facts.about,
    address: facts.address,
    coveredBy: facts.connectedBy === null ? null : toTagged<ActionID>(facts.connectedBy),
    access: toAccess(facts.access, before?.access),
  };
}

function toAccess(
  access: z.output<typeof factsSchema>['access'],
  before: ConnectedServer['access'] | undefined,
): ConnectedServer['access'] {
  const blank = { site: null, begun: null, tokenRef: null, isEnded: false };

  if ('keyRef' in access) {
    return { ...blank, clientID: '', scopes: [], keyRef: access.keyRef };
  }

  const { keepsSignIn, ...signIn } = access;

  return keepsSignIn && before !== undefined && before.keyRef === undefined
    ? { ...before, ...signIn }
    : {
        ...blank,
        ...signIn,
        isEnded: before !== undefined && (before.isEnded || before.tokenRef !== null),
      };
}
