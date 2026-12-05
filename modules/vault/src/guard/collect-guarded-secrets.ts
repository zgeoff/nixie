import { cardSecretSchema } from '../card/card-secret-schema';

// The texts of one entry's sealed secret that a result or a URL must never carry: a password as it
// is, and a card's number and code. The JSON that seals a card matches no text.
export function collectGuardedSecrets(kind: string, sealed: string): readonly string[] {
  if (kind !== 'card') {
    return [sealed];
  }

  const parsed = cardSecretSchema.safeParse(JSON.parse(sealed));

  return parsed.success ? [parsed.data.number, parsed.data.code] : [sealed];
}
