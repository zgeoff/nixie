import { buildValueForms } from './build-value-forms';
import type { GuardedKind, ValueForm } from './build-value-forms';

// A value that the model, a log or a URL must never carry, with the text that stands where it was
// cut
export interface GuardedValue {
  readonly value: string;
  readonly kind: GuardedKind;
  readonly marker: string;
}

// A form to cut, with the marker that replaces it
export interface MarkedForm {
  readonly form: ValueForm;
  readonly marker: string;
}

// Whether the minimum length leaves the value out: a text value shorter than the minimum is never
// matched, because a letter or two would cut most of any text. A card's number and code ignore the
// minimum.
export function isBelowMinimum(guarded: GuardedValue, minChars: number): boolean {
  return guarded.kind === 'text' && guarded.value.length < minChars;
}

// The forms of each value that the minimum length keeps, each with its value's marker. The one
// builder that a scrub and a URL check both use.
export function buildGuardedForms(
  values: readonly GuardedValue[],
  minChars: number,
): readonly MarkedForm[] {
  return values
    .filter((guarded) => !isBelowMinimum(guarded, minChars))
    .flatMap((guarded) =>
      buildValueForms(guarded.value, guarded.kind).map((form) => ({
        form,
        marker: guarded.marker,
      })),
    );
}
