import type { WiredReadPort } from '@heynixie/kernel';
import { secrets } from '@heynixie/secrets';
import type { Sites } from '@heynixie/secrets';
import type { Product } from '../accounts/types.ts';

export function buildCredentials(
  products: readonly Product[],
  readGrant: WiredReadPort<[string, string, string], Sites | null>,
) {
  return Object.fromEntries(
    products.flatMap((product) => {
      const id = product.id;
      const connect = product.connect;
      const purposes = product.purposes;

      return connect.kind === 'none'
        ? []
        : [
            [
              id,
              secrets.scoped.use({
                type: id,
                sites: connect.sites,
                bindings: Object.fromEntries(purposes.map((use) => [use.id, use.sites])),
                readGrant,
                ...(connect.kind === 'code' ? { signIn: connect.renewal } : {}),
              }),
            ] as const,
          ];
    }),
  );
}
