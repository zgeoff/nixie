import type { Description, Edit } from '../../types.ts';

// Whether an edit names a private line of the card, or a line the card doesn't have.
export function hasPrivateEdit(card: Description, edits: readonly Edit[]): boolean {
  return edits.some((edit) => {
    const line = card.fields.find(
      (field) =>
        'edit' in field &&
        field.edit !== undefined &&
        JSON.stringify(field.edit.path) === JSON.stringify(edit.path),
    );

    return line === undefined || line.isPrivate === true;
  });
}
