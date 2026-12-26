import { parseSecretRef } from '../stored/secrets-for.ts';
import type { PartHiding, SecretParts, SecretRead, Sites } from '../types.ts';
import type { HeldFill, SecretUse } from '../use/types.ts';

export interface StandInField {
  readonly control: string;
  readonly value: string;

  // Its secret, when several fields take parts of one. Left out, the control's name.
  readonly ref?: string;

  // Only a key that nixie keeps nowhere opens it, so value is not read.
  readonly isSealed?: boolean;

  // null for a value that goes where the approved action says
  readonly origins: readonly string[] | null;

  // Keeps the value as the one part of its secret, which holds the tab while it is typed.
  readonly hide?: PartHiding;

  // The parts of a value that is given whole, and the one that the field names.
  readonly parts?: SecretParts;
  readonly part?: string | undefined;

  // The parts don't hold the tab while one of them is typed.
  readonly isTabFree?: boolean;
}

const ONLY_PART = 'serial';

// A field to fill whose secret has its control's name as its ref.
export function buildTypedField(field: StandInField): HeldFill['fields'][number] {
  const isWrapped = field.parts === undefined && (field.hide !== undefined || !field.origins);
  const value = isWrapped ? JSON.stringify({ [ONLY_PART]: field.value }) : field.value;

  const read: SecretRead =
    field.isSealed === true ? { kind: 'sealed' } : { kind: 'present', value };

  const use: SecretUse = {
    ref: parseSecretRef(field.ref ?? field.control),
    source: { read: () => Promise.resolve(read) },
    sites: buildSites(field, isWrapped),
  };

  return {
    control: field.control,
    held: {
      ref: use.ref,
      part: field.part ?? (isWrapped ? ONLY_PART : undefined),
      readUse: () => Promise.resolve(use),
    },
  };
}

function buildSites(field: StandInField, isWrapped: boolean): Sites {
  const parts = isWrapped ? { [ONLY_PART]: { hide: field.hide ?? 'as-text' } } : field.parts;
  const held = field.isTabFree === true ? {} : ({ whileTyped: 'hold-tab' } as const);

  if (field.origins === null) {
    return { approvedByAction: true, placement: { kind: 'typed', parts: parts ?? {}, ...held } };
  }

  return {
    origins: field.origins,
    methods: [],
    placement: parts === undefined ? { kind: 'typed' } : { kind: 'typed', parts, ...held },
  };
}
