import type { PaymentSource } from '@heynixie/purchasing';
import type { vault } from '@heynixie/vault';

export function fromVault(records: Pick<ReturnType<typeof vault>, 'methods'>): PaymentSource {
  return { methods: () => records.methods() };
}
