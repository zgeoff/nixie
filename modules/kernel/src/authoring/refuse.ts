export function refuse<const Refusal>(refusal: Refusal) {
  return { kind: 'refused', refusal } as const;
}
