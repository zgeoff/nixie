export function buildOfferStandingKey(operation: string): readonly ['offer-standing', string] {
  return ['offer-standing', operation];
}
