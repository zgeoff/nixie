import type { KernelContext, KernelReadTx } from '../kernel-parts.ts';
import type { DescriptionField, Question } from '../types.ts';

// Gives each file line of a drawn card the file's name and type as they stand now, so a card never
// shows a name that a rename or a forget changed.
export async function readFileFacts(
  ktx: KernelReadTx,
  context: KernelContext,
  description: Question['description'],
): Promise<Question['description']> {
  if (description.kind !== 'drawn') {
    return description;
  }

  const fields: DescriptionField[] = [];

  for (const field of description.value.fields) {
    if ('file' in field) {
      const facts = await context.readFileFacts(ktx, field.file);

      fields.push({
        label: field.label,
        file: field.file,
        ...(field.point === undefined ? {} : { point: field.point }),
        ...(facts === null ? {} : { facts }),
        ...(field.isPrivate === undefined ? {} : { isPrivate: field.isPrivate }),
      });
    } else {
      fields.push(field);
    }
  }

  return { ...description, value: { ...description.value, fields } };
}
