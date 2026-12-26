import { SecretRefusedError } from '../secret-refused-error.ts';
import type { PartHiding, TypedPlacement } from '../types.ts';
import { parseParts } from './parse-parts.ts';

// What one field of a fill takes of a secret's value.
export interface FieldPart {
  // undefined for a value with no parts, which the field takes whole
  readonly hide: PartHiding | undefined;

  // Throws for a value that isn't exactly the listed parts, and says nothing of what it holds.
  readonly readText: (value: string) => string;
}

// Checks the part that a field names against the parts of its secret, before the secret is opened.
export function pickFieldPart(
  placement: Pick<TypedPlacement, 'parts'>,
  name: string | undefined,
): FieldPart {
  const parts = placement.parts;

  if (parts === undefined) {
    if (name !== undefined) {
      throw new SecretRefusedError('this secret has no parts, so a field can’t name one');
    }

    return { hide: undefined, readText: (value) => value };
  }

  const part = name !== undefined && Object.hasOwn(parts, name) ? parts[name] : undefined;

  if (name === undefined || part === undefined) {
    throw new SecretRefusedError(
      'this secret is typed one part to a field, so name one of its parts',
    );
  }

  return {
    hide: part.hide,
    readText: (value) => {
      const text = parseParts(value, parts)?.get(name);

      if (text === undefined) {
        throw new SecretRefusedError('this secret does not hold exactly the parts it should');
      }

      return text;
    },
  };
}
