import type { PaymentMethod } from './types.ts';

export function pickOffers(
  methods: readonly PaymentMethod[],
  acceptedKinds: readonly string[],
): PaymentMethod[] {
  return methods.filter((method) => acceptedKinds.includes(method.kind));
}
