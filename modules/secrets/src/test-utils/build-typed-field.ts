import { parseSecretRef } from '../stored/secrets-for.ts';
import type { FillRequest } from '../use/types.ts';

export interface StandInField {
  readonly control: string;
  readonly value: string;
  readonly origins: readonly string[];
}

// A field to fill whose secret has its control's name as its ID.
export function buildTypedField(field: StandInField): FillRequest['fields'][number] {
  const read = { kind: 'present' as const, value: field.value };

  return {
    control: field.control,
    use: {
      ref: parseSecretRef(field.control),
      source: { read: () => Promise.resolve(read) },
      binding: { origins: field.origins, methods: [], placement: { kind: 'typed' } },
    },
  };
}
