import type { ReadTx } from '@heynixie/kernel';
import type { ModelsDeps, ModelsScope } from '../types.ts';
import { readAccount } from './read-account.ts';
import { readLabel } from './read-label.ts';
import { readSelections } from './read-selections.ts';

export async function readAccountImpact(
  tx: ReadTx<ModelsScope>,
  deps: ModelsDeps<unknown>,
  connectionID: string,
) {
  const row = await readAccount(tx, connectionID);

  const held = await tx.db
    .selectFrom('models_grants')
    .select(['grant_id', 'purpose'])
    .where('connection_id', '=', connectionID)
    .orderBy('purpose')
    .execute();

  const uses = held.map((grant) => grant.purpose);
  const product = deps.products.find((item) => item.id === row?.provider);

  const destinations = [
    ...new Set(product?.purposes.filter((use) => uses.includes(use.id)).map((use) => use.origin)),
  ];

  const selected = await readSelections(tx, deps);

  const choices = selected.filter((item) => item.connectionID === connectionID);
  const label = row === undefined ? connectionID : await readLabel(tx, row);

  return {
    name: product === undefined ? label : `${label} (${product.name})`,
    basis: JSON.stringify([row?.revision, held, choices, destinations]),
    fields: [
      { label: 'Permitted uses', value: uses.join(', ') || 'None' },
      { label: 'Destinations', value: destinations.join(', ') || 'None' },
      {
        label: 'Selected for',
        value: choices.map((item) => `${item.name} (${item.model})`).join(', ') || 'Nothing yet',
      },
    ],
  };
}
