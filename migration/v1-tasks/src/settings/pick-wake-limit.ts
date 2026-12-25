export type PickedWakeLimit =
  | { readonly kind: 'none' }
  | { readonly kind: 'unreadable'; readonly detail: string }
  | { readonly kind: 'change'; readonly times: number };

// What v1 ran with when its config left the setting out, which is v2's own default too.
const V1_DEFAULT_HOP_LIMIT = 20;

export function pickWakeLimit(hopLimit: unknown): PickedWakeLimit {
  if (hopLimit === undefined || hopLimit === V1_DEFAULT_HOP_LIMIT) {
    return { kind: 'none' };
  }

  if (typeof hopLimit !== 'number' || !Number.isSafeInteger(hopLimit) || hopLimit < 1) {
    return {
      kind: 'unreadable',
      detail: "it isn't a whole number above 0, so v2 keeps its own default",
    };
  }

  return { kind: 'change', times: hopLimit };
}
