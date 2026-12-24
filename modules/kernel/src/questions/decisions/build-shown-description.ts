import type { Description } from '../../types.ts';

// The card as anyone may read it: a private line gives its label alone. The card's version still
// covers the words, because it was worked out from them.
export function buildShownDescription(description: Description): Description {
  return {
    ...description,
    fields: description.fields.map((field) =>
      field.isPrivate === true ? { label: field.label, isPrivate: true } : field,
    ),
  };
}
