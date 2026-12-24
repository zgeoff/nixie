import { parseSecretRef } from '../stored/secrets-for.ts';
import type { CardPart, SecretRead, Sites } from '../types.ts';
import type { HeldFill, SecretUse } from '../use/types.ts';

export interface StandInField {
  readonly control: string;
  readonly value: string;

  // Only a key that nixie keeps nowhere opens it, so value is not read.
  readonly isSealed?: boolean;

  // null for a card that goes where the approved action says
  readonly origins: readonly string[] | null;
  readonly cardPart?: CardPart;
}

// A field to fill whose secret has its control's name as its ref.
export function buildTypedField(field: StandInField): HeldFill['fields'][number] {
  const read: SecretRead =
    field.isSealed === true ? { kind: 'sealed' } : { kind: 'present', value: field.value };

  const use: SecretUse = {
    ref: parseSecretRef(field.control),
    source: { read: () => Promise.resolve(read) },
    sites: buildSites(field),
  };

  return {
    control: field.control,
    held: { ref: use.ref, readUse: () => Promise.resolve(use) },
  };
}

function buildSites(field: StandInField): Sites {
  if (field.origins === null) {
    return {
      approvedByAction: true,
      placement: { kind: 'typed', cardPart: field.cardPart ?? 'number' },
    };
  }

  return {
    origins: field.origins,
    methods: [],
    placement: {
      kind: 'typed',
      ...(field.cardPart === undefined ? {} : { cardPart: field.cardPart }),
    },
  };
}
