// The part of the root that a reference names, or undefined when it names none, as a reference to
// another document does.
export function resolveSchemaRef(ref: string, root: unknown): unknown {
  if (!ref.startsWith('#')) {
    return undefined;
  }

  // Zod writes a name as it is, so a percent sign in one may start no escape.
  return resolvePointer(ref.slice(1), root) ?? resolvePointer(decodeEscapes(ref.slice(1)), root);
}

function resolvePointer(pointer: string, root: unknown): unknown {
  const [start, ...steps] = pointer.split('/');

  if (start !== '') {
    return undefined;
  }

  let node = root;

  for (const step of steps) {
    const name = step.replaceAll('~1', '/').replaceAll('~0', '~');

    if (typeof node !== 'object' || node === null || !Object.hasOwn(node, name)) {
      return undefined;
    }

    // An own property, looked up without a copy of what may be a long list of parts.
    node = Object.getOwnPropertyDescriptor(node, name)?.value;
  }

  return node;
}

function decodeEscapes(pointer: string): string {
  try {
    return decodeURIComponent(pointer);
  } catch {
    return pointer;
  }
}
