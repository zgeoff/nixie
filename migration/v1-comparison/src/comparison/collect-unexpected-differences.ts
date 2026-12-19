import { match } from 'ts-pattern';
import type { ExpectedDifference, ExpectedPart } from '../types.ts';
import type { Difference } from './collect-differences.ts';

export interface UnexpectedDifferences {
  // each difference that no entry lists, with the part an entry would list it by
  readonly unlisted: readonly (ExpectedPart & {
    readonly step: string | null;
    readonly text: string;
  })[];

  // each listed part that no difference matched, because v1 and v2 now agree there, or the text
  // on its side changed
  readonly unmatched: readonly ExpectedPart[];

  // each entry that a step removes, where that step is done
  readonly removedByDoneSteps: readonly string[];
}

interface ExpectedList {
  readonly differences: readonly Difference[];
  readonly expected: readonly ExpectedDifference[];
  readonly doneSteps: readonly string[];
}

// Holds the differences up against the list of expected ones. A difference that no entry lists
// fails the comparison, and so do a listed part that matched nothing and an entry whose step is done.
export function collectUnexpectedDifferences(given: ExpectedList): UnexpectedDifferences {
  const found = given.differences.map((difference) => ({
    side: difference.side,
    thread: difference.thread,
    part: difference.part,
    digest: toDigest(difference.text),
    step: difference.step,
    text: difference.text,
  }));

  const listed = given.expected.flatMap((entry) => entry.parts);

  return {
    unlisted: found.filter((difference) => !listed.some((part) => isSamePart(part, difference))),
    unmatched: listed.filter((part) => !found.some((difference) => isSamePart(part, difference))),
    removedByDoneSteps: given.expected
      .filter((entry) =>
        match(entry.why)
          .with({ kind: 'step' }, (why) => given.doneSteps.includes(why.step))
          .otherwise(() => false),
      )
      .map((entry) => entry.what),
  };
}

// The start of the text's SHA-256, which pins a listed part to the exact text it lists.
export function toDigest(text: string): string {
  return new Bun.CryptoHasher('sha256').update(text).digest('hex').slice(0, 12);
}

function isSamePart(listed: ExpectedPart, found: ExpectedPart): boolean {
  return (
    listed.side === found.side &&
    listed.thread === found.thread &&
    listed.part === found.part &&
    listed.digest === found.digest
  );
}
