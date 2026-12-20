import { parseSecretRef } from '../stored/secrets-for.ts';
import type { CardPart } from '../types.ts';
import type { PageFill } from '../use/types.ts';

export interface StandInField {
  readonly control: string;
  readonly value: string;
  readonly origins: readonly string[];
  readonly cardPart?: CardPart;
}

// A field to fill whose secret has its control's name as its ref.
export function buildTypedField(field: StandInField): PageFill['fields'][number] {
  const read = { kind: 'present' as const, value: field.value };

  return {
    control: field.control,
    use: {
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
    },
  };
}
