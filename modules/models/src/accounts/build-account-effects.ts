import type { Effect } from '@heynixie/kernel';
import type { Product } from './types.ts';

type Action =
  | 'models.connect'
  | 'models.allow'
  | 'models.revoke'
  | 'models.replace'
  | 'models.disconnect';

// An allow must cover every affected use. An ask or a denial can name just one.
export function buildAccountEffects(products: readonly Product[], operation: Action) {
  const byProduct = new Map<string, ReadonlyMap<string, Effect>>();
  const declared = new Set<Effect>([operation]);

  for (const product of products) {
    const effects = new Map<string, Effect>();

    if (operation === 'models.connect') {
      effects.set('', `${operation}.${product.id}`);
    } else {
      for (const purpose of product.purposes) {
        if (
          operation !== 'models.allow' ||
          purpose.allowOperation === undefined ||
          purpose.allowOperation === operation
        ) {
          effects.set(purpose.id, `${operation}.${purpose.id}.${product.id}`);
        }
      }
    }

    byProduct.set(product.id, effects);

    for (const value of effects.values()) {
      declared.add(value);
    }
  }

  return {
    declared: [...declared],
    pick: (id: string | null, selected: readonly string[] = []) => {
      const effects = id === null ? undefined : byProduct.get(id);

      const specific =
        selected.length === 0
          ? [...(effects?.values() ?? [])]
          : selected.flatMap((purpose) => effects?.get(purpose) ?? []);

      return [operation, ...specific];
    },
  };
}
