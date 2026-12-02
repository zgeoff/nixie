import { capitalizeFirst } from '@heynixie/wire/text';

// The values that tool text reads as `{{ owner.name }}` and `{{ owner.nameAtSentenceStart }}`: the
// same two paths, with the same values, as the prompts'.
export function buildToolTextValues(ownerName: string): ReadonlyMap<string, string> {
  return new Map([
    ['owner.name', ownerName],
    ['owner.nameAtSentenceStart', capitalizeFirst(ownerName)],
  ]);
}
