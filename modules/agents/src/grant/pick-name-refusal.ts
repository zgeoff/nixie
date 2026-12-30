interface NameRequest {
  readonly name: string;

  // the names of the other active agents, and the labels of the installed actors
  readonly taken: readonly string[];
}

// Cards and activity name an actor by its label, so two that read alike would mislead the user.
export function pickNameRefusal(request: NameRequest): { readonly kind: 'name-taken' } | null {
  const wanted = toComparable(request.name);

  return request.taken.some((name) => toComparable(name) === wanted)
    ? { kind: 'name-taken' }
    : null;
}

function toComparable(name: string): string {
  return name.normalize('NFKC').trim().replaceAll(/\s+/gu, ' ').toLowerCase();
}
