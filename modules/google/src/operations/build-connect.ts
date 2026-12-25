import { done, field, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { SecretRefusedError } from '@heynixie/secrets';
import { match } from 'ts-pattern';
import { z } from 'zod';
import {
  ACCOUNT_SUBJECT_TYPE,
  APIS_ORIGIN,
  CLIENT_SUBJECT_TYPE,
  GMAIL_ORIGIN,
  GOOGLE,
  PERMISSION_SCOPES,
  SIGN_IN_KINDS,
  TOKEN_ORIGIN,
} from '../constants.ts';
import { readAccount } from '../state/read-account.ts';
import { readClient } from '../state/read-client.ts';
import type { GoogleClients, GoogleOptions, GoogleScope, GoogleSignIns } from '../types.ts';
import { NO_ACCOUNT_WORDS, noAccount } from './no-account.ts';
import { NO_CLIENT_WORDS, noClient } from './no-client.ts';

const connectInput = z.strictObject({
  accountID: field
    .id(ACCOUNT_SUBJECT_TYPE)
    .exactOptional()
    .describe('The account to sign in to again. Leave it out to connect a new one.'),
});

const connectOutput = z.object({
  authorizeURL: z.string().describe("Google's own page, for your browser to open."),
  expiresAtMs: field.time(),
});

const connectRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('no-web-address') }),
  noClient,
  noAccount,

  // Such as a sign-in from outside your browser. reason is nixie's own sentence.
  z.object({ kind: z.literal('not-begun'), reason: z.string() }),
]);

type ConnectInput = z.infer<typeof connectInput>;

interface ConnectParts {
  readonly clients: Pick<GoogleClients, 'seal'>;
  readonly signIns: Pick<GoogleSignIns, 'begin'>;
}

// Begins a sign-in on Google's own page, which your browser then opens. Signing in again to an account
// keeps its ID, and Google's answer for another account is refused.
export function buildConnect(
  options: Pick<GoogleOptions, 'returnURL'>,
  parts: ConnectParts,
): Operation<
  GoogleScope,
  ConnectInput,
  z.infer<typeof connectOutput>,
  z.infer<typeof connectRefusal>
> {
  const readReady = async (tx: ReadTx<GoogleScope>, input: ConnectInput) => {
    if (options.returnURL === null) {
      return refuse({ kind: 'no-web-address' as const });
    }

    const client = await readClient(tx);

    if (client === null) {
      return refuse({ kind: 'no-client' as const });
    }

    const account = input.accountID === undefined ? null : await readAccount(tx, input.accountID);

    return input.accountID !== undefined && account === null
      ? refuse({ kind: 'no-account' as const })
      : ({ kind: 'ready', client, account } as const);
  };

  return {
    description:
      'Begins a sign-in to a Google account, and returns the address of the page where you finish it.',
    input: connectInput,
    output: connectOutput,
    refusal: connectRefusal,
    describeRefusal: (refusal) =>
      match(refusal)
        .with(
          { kind: 'no-web-address' },
          () => 'nixie has no web address that Google could send your browser back to.',
        )
        .with({ kind: 'no-client' }, () => NO_CLIENT_WORDS)
        .with({ kind: 'no-account' }, () => NO_ACCOUNT_WORDS)
        .with({ kind: 'not-begun' }, (refused) => `The sign-in did not begin: ${refused.reason}.`)
        .exhaustive(),
    secret: { output: ['authorizeURL'] },
    check: async (input, tx) => {
      const ready = await readReady(tx, input);

      return ready.kind === 'ready' ? undefined : ready;
    },
    impact: async (input, tx) => {
      const account = input.accountID === undefined ? null : await readAccount(tx, input.accountID);

      const uses =
        account === null ? {} : { uses: [{ type: ACCOUNT_SUBJECT_TYPE, id: account.accountID }] };

      return {
        changesData: true,
        undoable: false,
        destinations: [],

        // This action stands in for your answer when a worker goes to Google for the account.
        contacts: [TOKEN_ORIGIN, GMAIL_ORIGIN, APIS_ORIGIN],
        widensAccess: account === null,
        ...uses,
      };
    },
    describe: async (input, tx) => {
      const account = input.accountID === undefined ? null : await readAccount(tx, input.accountID);

      return account === null
        ? { sentence: 'Connect a Google account', fields: [] }
        : {
            sentence: 'Sign in again to a Google account',
            fields: [{ label: 'Account', value: account.address }],
          };
    },
    apply: async (tx, input) => {
      const ready = await readReady(tx, input);

      if (ready.kind !== 'ready') {
        return ready;
      }

      try {
        const begun = await parts.signIns.begin(tx, {
          provider: GOOGLE,
          client: { id: ready.client.clientID, secret: parts.clients.seal(ready.client.secretRef) },
          scopes: ['openid', 'email', ...Object.values(PERMISSION_SCOPES)],
          params: { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true' },
          sites: {
            origins: [GMAIL_ORIGIN, APIS_ORIGIN],
            methods: ['GET', 'POST', 'PATCH', 'DELETE'],
            placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
          },
          returnTo: '/google',
          ...(ready.account === null ? {} : { replaces: ready.account.signInRef }),
        });

        await tx.append({
          kind: SIGN_IN_KINDS.begun,
          subject: { type: CLIENT_SUBJECT_TYPE, id: ready.client.subjectID },
          clear: { signIn: begun.signIn, actionID: tx.action.id, expiresAtMs: begun.expiresAtMs },
        });

        return done({ authorizeURL: begun.authorizeURL, expiresAtMs: begun.expiresAtMs });
      } catch (error) {
        if (error instanceof SecretRefusedError) {
          return refuse({ kind: 'not-begun' as const, reason: error.message });
        }

        throw error;
      }
    },
  };
}
