import { z } from 'zod';

export interface IDTokenExpected {
  readonly issuer: string;
  readonly audience: string;
  readonly nowMs: number;
}

export type ParsedIDToken =
  | { readonly kind: 'account'; readonly subject: string; readonly email: string | null }
  | { readonly kind: 'wrong-issuer' }

  // it is for another client, it has ended, or it can't be read
  | { readonly kind: 'invalid' };

const checkedSchema = z.object({
  iss: z.string(),
  aud: z.union([z.string(), z.string().array()]),
  exp: z.number(),
});

const accountSchema = z.object({ sub: z.string().min(1), email: z.string().optional() });

// Reads an ID token that the token site itself returned. The issuer, the audience and the end date are
// checked first, and the account is read only then. The signature isn't checked, because the token
// came over https from the site and passed through no client.
export function parseIDToken(idToken: string, expected: IDTokenExpected): ParsedIDToken {
  const claims = parseClaims(idToken);
  const checked = checkedSchema.safeParse(claims);

  if (!checked.success) {
    return { kind: 'invalid' };
  }

  if (checked.data.iss !== expected.issuer) {
    return { kind: 'wrong-issuer' };
  }

  const isForClient = [checked.data.aud].flat().includes(expected.audience);
  const account = accountSchema.safeParse(claims);

  if (!isForClient || checked.data.exp * 1000 <= expected.nowMs || !account.success) {
    return { kind: 'invalid' };
  }

  return { kind: 'account', subject: account.data.sub, email: account.data.email ?? null };
}

function parseClaims(idToken: string): unknown {
  try {
    const text = Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8');
    const claims: unknown = JSON.parse(text);

    return claims;
  } catch {
    return null;
  }
}
