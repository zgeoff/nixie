import { z } from 'zod';

// An object with exactly these fields. A missing object or an extra field gets an issue that names
// the fields to send.
export function buildStrictInput<const Shape extends z.core.$ZodLooseShape>(shape: Shape) {
  const names = Object.keys(shape).join(', ');

  return z.strictObject(shape, {
    error: (issue) => {
      const unknownFields = issue.code === 'unrecognized_keys' ? issue.keys : null;

      return pickObjectIssue(unknownFields, names);
    },
  });
}

function pickObjectIssue(unknownFields: readonly string[] | null, names: string): string {
  if (unknownFields !== null) {
    return `remove ${unknownFields.join(', ')}; send only ${names}`;
  }

  if (names === '') {
    return 'send an empty object';
  }

  return `send an object with ${names}`;
}
