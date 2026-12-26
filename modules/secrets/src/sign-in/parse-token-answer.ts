import { z } from 'zod';
import type { GrantReply } from '../use/send-grant.ts';
import { parseIDToken } from './parse-id-token.ts';
import type { PendingSignIn, SignInFailure, SignedIn } from './types.ts';

export interface KeptTokens {
  readonly refreshToken: string;
  readonly account: SignedIn['account'];
  readonly scopes: readonly string[];
  readonly endsAtMs: number | null;
}

export type TokenAnswer =
  | ({ readonly kind: 'tokens' } & KeptTokens)
  | {
      readonly kind: 'refused';
      readonly reason: SignInFailure;

      // A token that came all the same, which nixie ends at the provider.
      readonly token: string | null;

      // Whose token it is, when an ID token that can be trusted said so.
      readonly account: SignedIn['account'];
    };

const answerSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  scope: z.string().optional(),

  // No standard names the end of a sign-in. Providers that tell it use one of these.
  refresh_token_expires_in: z.number().positive().optional(),
  refresh_expires_in: z.number().positive().optional(),
});

const namedSchema = z.object({ id_token: z.string() });

// What a token site made of the code. A reply with no lasting token, or with an account that can't be
// trusted, keeps nothing.
export function parseTokenAnswer(
  reply: GrantReply,
  pending: Pick<PendingSignIn, 'clientID' | 'provider' | 'scopes'>,
  nowMs: number,
): TokenAnswer {
  if (!reply.isOK) {
    const isBroken = reply.status >= 500 || reply.status === 429;

    return {
      kind: 'refused',
      reason: isBroken ? 'provider-unreachable' : 'provider-refused',
      token: null,
      account: null,
    };
  }

  const token = findToken(reply.body);
  const idToken = namedSchema.safeParse(reply.body).data?.id_token;
  const issuer = pending.provider.issuer;

  // With no issuer to hold it to, an ID token proves nothing.
  const account =
    idToken === undefined || issuer === undefined
      ? null
      : parseIDToken(idToken, { issuer, audience: pending.clientID, nowMs });

  if (account !== null && account.kind !== 'account') {
    const reason = account.kind === 'wrong-issuer' ? 'wrong-issuer' : 'provider-refused';

    return { kind: 'refused', reason, token, account: null };
  }

  const known = account === null ? null : { subject: account.subject, email: account.email };
  const parsed = answerSchema.safeParse(reply.body);

  if (!parsed.success) {
    return { kind: 'refused', reason: 'provider-refused', token, account: known };
  }

  const answer = parsed.data;

  if (answer.refresh_token === undefined) {
    return { kind: 'refused', reason: 'nothing-lasting', token, account: known };
  }

  const lastsSeconds = answer.refresh_token_expires_in ?? answer.refresh_expires_in;

  return {
    kind: 'tokens',
    refreshToken: answer.refresh_token,
    account: known,

    // A provider that says nothing granted what was asked.
    scopes:
      answer.scope === undefined
        ? pending.scopes
        : answer.scope.split(' ').filter((scope) => scope !== ''),
    endsAtMs: lastsSeconds === undefined ? null : nowMs + lastsSeconds * 1000,
  };
}

const lastingSchema = z.object({ refresh_token: z.string().min(1) });
const shortSchema = z.object({ access_token: z.string().min(1) });

// The token of an answer, also of one that nixie can't read whole, because each has to end.
function findToken(body: unknown): string | null {
  return (
    lastingSchema.safeParse(body).data?.refresh_token ??
    shortSchema.safeParse(body).data?.access_token ??
    null
  );
}
