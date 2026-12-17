import type { SearchOwner } from '../types.ts';

// What is wrong with the declarations, or undefined. A kind belongs to one owner, and only that
// owner may declare it, so a search scope never finds another owner's subjects.
export function findDeclarationIssue(owners: readonly SearchOwner[]): string | undefined {
  const owned = new Set<string>();
  const declared = new Set<string>();

  for (const owner of owners) {
    if (owned.has(owner.owner)) {
      return `${owner.owner} is listed twice; list each owner once with all its declarations`;
    }

    owned.add(owner.owner);

    for (const declaration of owner.declarations) {
      if (!declaration.kind.startsWith(`${owner.owner}.`)) {
        return `${owner.owner} declares ${declaration.kind}, which is not its own kind; declare only kinds named ${owner.owner}.<name>`;
      }

      if (declared.has(declaration.kind)) {
        return `${declaration.kind} is declared twice; declare each kind once`;
      }

      if (declaration.keywords === undefined && declaration.vectors === undefined) {
        return `${declaration.kind} gives no text; give it keywords, vectors or both`;
      }

      declared.add(declaration.kind);
    }
  }

  return undefined;
}
