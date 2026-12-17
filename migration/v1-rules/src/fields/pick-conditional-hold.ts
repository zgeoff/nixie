// The effects a hold meets a tool on, when v1 declared every one of them on only some of its calls,
// or null when the hold meets the tool on an effect v1 always declared.
export function pickConditionalHold(
  declared: readonly string[] | null | undefined,
  v1Effects: readonly string[] | null,
  partial: readonly string[],
  role: 'grant' | 'hold',
): readonly string[] | null {
  if (role !== 'hold' || v1Effects === null || declared === null || declared === undefined) {
    return null;
  }

  const met = declared.filter((effect) => v1Effects.includes(effect));

  return met.length > 0 && met.every((effect) => partial.includes(effect)) ? met : null;
}
