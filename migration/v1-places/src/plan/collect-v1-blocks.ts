import { isRecord } from '@zgeoff/std';
import type { Refusal, V1BlockRule } from '../types.ts';
import { parseV1Pattern } from './parse-v1-pattern.ts';
import type { ReadablePlace } from './parse-v1-pattern.ts';

export interface V1Block extends ReadablePlace {
  // null for a rule whose change v1 kept no time of
  readonly atMs: number | null;
}

export interface V1Blocks {
  // by the place's text, each once
  readonly blocks: ReadonlyMap<string, V1Block>;
  readonly refusals: readonly Refusal[];
}

// Every place that v1's two block rules list. Each one it can't bring in refuses the import, named by
// the entry's short ID, or by where the rule lists it when the directory has no entry. shortIDs holds
// the short ID of each entry in the directory, by its text in a rule in lower case.
export function collectV1Blocks(
  rules: readonly V1BlockRule[],
  shortIDs: ReadonlyMap<string, string>,
): V1Blocks {
  const blocks = new Map<string, V1Block>();

  const refusals: Refusal[] = [];

  for (const rule of rules) {
    const patterns = parseDestinations(rule.rule);

    if (patterns === null) {
      refusals.push({
        code: 'place-blocks-unreadable',
        detail: `v1's rule ${rule.ruleID} is in force, and it isn't a deny with a list of places that the import can read, so the places you blocked would be lost. Restore the v1 data from a backup taken by v1, or remove the rule in v1 and block the places again on its places page. Then stop v1 and import again.`,
      });

      continue;
    }

    for (const [index, pattern] of patterns.entries()) {
      const place = parseV1Pattern(pattern);

      if (place === null) {
        const shortID = shortIDs.get(pattern.toLowerCase());

        const which =
          shortID === undefined
            ? `entry ${String(index + 1)} of v1's rule ${rule.ruleID}`
            : `the place ${shortID}`;

        refusals.push({
          code: 'place-block-unreadable',
          detail: `you blocked ${which} in v1, and this version of nixie can't hold a place in that form, such as a chat handle, so the block would be lost. Lift the block in v1, or block the place in another form there. Then stop v1 and import again.`,
        });
      } else if (!blocks.has(place.text)) {
        blocks.set(place.text, { ...place, atMs: rule.changedAtMs });
      }
    }
  }

  return { blocks, refusals };
}

// The places the rule lists, or null for a rule that is no plain list of them. v1 writes these rules
// itself, so a keyword such as @known, which could deny more, is one that somebody wrote by hand.
function parseDestinations(text: string | null): readonly string[] | null {
  const rule = text === null ? null : parseJSON(text);
  const listed = isRecord(rule) && rule['outcome'] === 'deny' ? rule['destinations'] : null;

  if (!Array.isArray(listed) || listed.length === 0) {
    return null;
  }

  const patterns = listed.filter((entry) => typeof entry === 'string' && !entry.startsWith('@'));

  return patterns.length === listed.length ? patterns : null;
}

function parseJSON(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
