import { isPlaceCovered } from './is-place-covered';
import { parsePlace } from './parse-place';
import type { PlaceKey } from './types';

export function isTypedPlaceCovering(typed: readonly PlaceKey[], destination: string): boolean {
  const text = { parsed: parsePlace(destination), raw: destination };

  return typed.some((key) => isPlaceCovered(key, text));
}
