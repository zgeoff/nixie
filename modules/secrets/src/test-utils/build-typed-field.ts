import { parseSecretRef } from '../stored/secrets-for.ts';
import type { CardPart } from '../types.ts';
import type { HeldFill, SecretUse } from '../use/types.ts';

export interface StandInField {
  readonly control: string;
  readonly value: string;
  readonly origins: readonly string[];
  readonly cardPart?: CardPart;
}

// A field to fill whose secret has its control's name as its ref.
export function buildTypedField(field: StandInField): HeldFill['fields'][number] {
  const read = { kind: 'present' as const, value: field.value };

  const use: SecretUse = {
    ref: parseSecretRef(field.control),
    source: { read: () => Promise.resolve(read) },
    binding: {
      origins: field.origins,
      methods: [],
      placement: {
        kind: 'typed',
        ...(field.cardPart === undefined ? {} : { cardPart: field.cardPart }),
      },
    },
  };

  return {
    control: field.control,
    held: { ref: use.ref, readUse: () => Promise.resolve(use) },
  };
}
