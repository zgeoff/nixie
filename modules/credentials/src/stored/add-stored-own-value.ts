import type { Secrets } from '../file/load-secrets';

export function addStoredOwnValue(
  ownValues: Secrets['ownValues'],
  name: string,
  value: string,
): void {
  ownValues.add({ group: 'model_credentials', name: `stored:${name}`, value });
}
