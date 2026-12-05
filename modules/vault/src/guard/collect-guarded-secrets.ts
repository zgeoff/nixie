import { cardSecretSchema } from '../card/card-secret-schema';

export interface GuardedSecret {
  readonly secret: string;

  // a card's code, whose few digits a URL path may hold by chance
  readonly isCardCode: boolean;
}

// The texts of one entry's sealed secret that a result or a URL must never carry: a password as it
// is, and a card's number and code. The JSON that seals a card matches no text.
export function collectGuardedSecrets(kind: string, sealed: string): readonly GuardedSecret[] {
  if (kind !== 'card') {
    return [{ secret: sealed, isCardCode: false }];
  }

  const parsed = cardSecretSchema.safeParse(JSON.parse(sealed));

  return parsed.success
    ? [
        { secret: parsed.data.number, isCardCode: false },
        { secret: parsed.data.code, isCardCode: true },
      ]
    : [{ secret: sealed, isCardCode: false }];
}
