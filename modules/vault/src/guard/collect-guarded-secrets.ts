import { cardSecretSchema } from '../card/card-secret-schema';

// What a guarded secret is of its entry, which a mask names
export type GuardedPart = 'password' | 'card number' | 'card code';

export interface GuardedSecret {
  readonly secret: string;

  // a card's code, whose few digits a URL path may hold by chance
  readonly isCardCode: boolean;

  readonly part: GuardedPart;
}

// The texts of one entry's sealed secret that a result or a URL must never carry: a password as it
// is, and a card's number and code. The JSON that seals a card matches no text.
export function collectGuardedSecrets(kind: string, sealed: string): readonly GuardedSecret[] {
  if (kind !== 'card') {
    return [{ secret: sealed, isCardCode: false, part: 'password' }];
  }

  const parsed = cardSecretSchema.safeParse(JSON.parse(sealed));

  return parsed.success
    ? [
        { secret: parsed.data.number, isCardCode: false, part: 'card number' },
        { secret: parsed.data.code, isCardCode: true, part: 'card code' },
      ]
    : [{ secret: sealed, isCardCode: false, part: 'password' }];
}
