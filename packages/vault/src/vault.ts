import type { Space } from '@heynixie/core';
import { feature, operation } from '@heynixie/core';
import { z } from 'zod';

export const vaultMethod = z.object({
  id: z.string(),
  kind: z.string(),
  label: z.string(),
});

export type VaultMethod = z.output<typeof vaultMethod>;

export function vault(space: Space) {
  const records = feature('vault', 'List saved payment methods', {
    list: operation({
      help: 'List saved payment methods by kind and label',
      example: {},
      input: z.object({}),
      output: z.array(vaultMethod),
      run: () => space.list(vaultMethod),
    }),
  });

  return Object.assign(records, {
    methods: (): Promise<VaultMethod[]> => space.list(vaultMethod),
    writeMethod: (method: VaultMethod): Promise<VaultMethod> => space.put(method),
  });
}
