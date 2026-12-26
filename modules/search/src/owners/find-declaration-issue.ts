import type { SearchOwner } from '../types.ts';
import { toIndexName } from './to-index-name.ts';

// What is wrong with the declarations, or undefined. A kind belongs to one owner, and only that
// owner may declare it, so a search scope never finds another owner's subjects. An owner may index
// one kind twice, each time under its own name.
export function findDeclarationIssue(owners: readonly SearchOwner[]): string | undefined {
  const owned = new Set<string>();
  const declared = new Set<string>();

  for (const owner of owners) {
    const index = toIndexName(owner.owner, owner.name);

    if (owned.has(index)) {
      return owner.name === undefined
        ? `${owner.owner} is listed twice; list each owner once with all its declarations, or give each index a name`
        : `${owner.owner} names two indexes ${owner.name}; give each index its own name`;
    }

    owned.add(index);

    for (const declaration of owner.declarations) {
      if (!declaration.kind.startsWith(`${owner.owner}.`)) {
        return `${owner.owner} declares ${declaration.kind}, which is not its own kind; declare only kinds named ${owner.owner}.<name>`;
      }

      if (declared.has(`${index}/${declaration.kind}`)) {
        return `${declaration.kind} is declared twice; declare each kind once`;
      }

      if (declaration.keywords === undefined && declaration.vectors === undefined) {
        return `${declaration.kind} gives no text; give it keywords, vectors or both`;
      }

      declared.add(`${index}/${declaration.kind}`);
    }
  }

  return undefined;
}
