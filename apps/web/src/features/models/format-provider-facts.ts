import { namePurpose } from './name-purpose.ts';
import type { ShownProvider } from './types.ts';

// What an account at the provider can do, and how many models it lists.
export function formatProviderFacts(provider: Pick<ShownProvider, 'purposes' | 'models'>): string {
  const count = provider.models.length;

  return [
    provider.purposes.map((use) => namePurpose(use.id)).join(', '),
    count === 0 ? '' : `${String(count)} ${count === 1 ? 'model' : 'models'}`,
  ]
    .filter((fact) => fact !== '')
    .join(' · ');
}
