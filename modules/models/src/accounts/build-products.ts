import invariant from 'tiny-invariant';
import type { Provider } from '../types.ts';
import type { Media, Product, Purpose } from './types.ts';

export const TEXT_USES = [
  {
    id: 'conversation',
    disclosure:
      'Send messages, attachments, tool results and instructions for conversation and summaries of long threads.',
  },
  {
    id: 'activity',
    disclosure: 'Send recent tool activity to describe what the assistant is doing.',
  },
  { id: 'call-summary', disclosure: 'Send the call transcript for a written summary.' },
] as const;

export function buildProducts(
  providers: readonly Provider<unknown>[],
  media: Media | undefined,
  textUses: readonly Pick<Purpose, 'id' | 'disclosure' | 'requires'>[],
): Product[] {
  const products = new Map<string, Product>();

  for (const provider of providers) {
    const connect = provider.connect;

    invariant(
      typeof provider.buildProfile === 'function' && typeof provider.findPrice === 'function',
      `no executor for ${provider.id} text`,
    );

    const purposes =
      connect.kind === 'none'
        ? []
        : textUses.map((use) => ({ ...use, ...provider.reaches, sites: connect.sites }));

    products.set(provider.id, { id: provider.id, name: provider.name, connect, purposes });
  }

  for (const product of media?.products ?? []) {
    for (const use of product.purposes) {
      invariant(
        media?.hasExecutor(product.id, use.id) === true,
        `no executor for ${product.id} ${use.id}`,
      );
    }

    const before = products.get(product.id);

    invariant(
      product.connect.kind === 'paste' && (before === undefined || before.connect.kind === 'paste'),
      'media needs a key',
    );

    const merged =
      before === undefined
        ? product
        : { ...before, purposes: [...before.purposes, ...product.purposes] };

    products.set(product.id, merged);
  }

  for (const product of products.values()) {
    invariant(
      new Set(product.purposes.map((use) => use.id)).size === product.purposes.length,
      'each purpose needs one binding per product',
    );
  }

  return [...products.values()];
}
