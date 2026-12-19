import { match } from 'ts-pattern';
import type { ExpectedDifference, ExpectedPart } from '../types.ts';
import type { Difference } from './collect-differences.ts';

interface UnlistedDifference {
  readonly side: 'v1' | 'v2';
  readonly thread: string;
  readonly part: string;
  readonly digest: string;
  readonly step: number;
  readonly text: string;
}

export interface UnexpectedDifferences {
  // each difference that no listed step covers, with the digest an entry would pin
  readonly unlisted: readonly UnlistedDifference[];

  // each listed part, with the steps where no difference matched it, because v1 and v2 now agree
  // there, or the text on its side changed
  readonly unmatched: readonly ExpectedPart[];

  // each entry that a step of the build removes, where that step is done
  readonly removedByDoneSteps: readonly string[];
}

interface ExpectedList {
  readonly differences: readonly Difference[];
  readonly expected: readonly ExpectedDifference[];
  readonly doneSteps: readonly string[];
}

// Each listed step of a part covers one difference with the part's text in that step. The rest of
// the differences, each listed step that matched nothing, and each entry whose step of the build
// is done fail the comparison.
export function collectUnexpectedDifferences(given: ExpectedList): UnexpectedDifferences {
  const open = new Map<string, number[]>();

  for (const part of given.expected.flatMap((entry) => entry.parts)) {
    open.set(toPartKey(part), [...(open.get(toPartKey(part)) ?? []), ...part.steps]);
  }

  const unlisted = given.differences.flatMap((difference): readonly UnlistedDifference[] => {
    const found = { ...difference, digest: toDigest(difference.text) };
    const steps = open.get(toPartKey(found)) ?? [];
    const index = steps.indexOf(found.step);

    if (index !== -1) {
      steps.splice(index, 1);

      return [];
    }

    return [found];
  });

  const unmatched = given.expected
    .flatMap((entry) => entry.parts)
    .filter((part, index, parts) => parts.findIndex((other) => isSameKey(other, part)) === index)
    .flatMap((part): readonly ExpectedPart[] => {
      const steps = open.get(toPartKey(part)) ?? [];

      return steps.length > 0 ? [{ ...part, steps }] : [];
    });

  return {
    unlisted,
    unmatched,
    removedByDoneSteps: given.expected
      .filter((entry) =>
        match(entry.why)
          .with({ kind: 'step' }, (why) => given.doneSteps.includes(why.step))
          .otherwise(() => false),
      )
      .map((entry) => entry.what),
  };
}

interface PartKey {
  readonly side: string;
  readonly thread: string;
  readonly part: string;
  readonly digest: string;
}

function toPartKey(part: PartKey): string {
  return JSON.stringify([part.side, part.thread, part.part, part.digest]);
}

// The start of the text's SHA-256, which pins a listed part to the exact text it lists.
export function toDigest(text: string): string {
  return new Bun.CryptoHasher('sha256').update(text).digest('hex').slice(0, 12);
}

function isSameKey(left: PartKey, right: PartKey): boolean {
  return toPartKey(left) === toPartKey(right);
}
