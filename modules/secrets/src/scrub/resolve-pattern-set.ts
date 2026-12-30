import type { ValueForm } from './types.ts';

interface FormGroup {
  readonly any: RegExp;
  readonly forms: readonly ValueForm[];

  // Its forms find more than a bare value only in a text with an escape.
  readonly isEncoded: boolean;
}

// The forms joined into groups. A group that finds nothing in a text rules out each of its forms with
// one pass.
export interface PatternSet {
  readonly groups: readonly FormGroup[];
}

// The forms of one kind and one set of flags, since a group can't mix flags.
interface Bucket {
  readonly isEncoded: boolean;
  readonly flags: string;
  readonly groups: FormGroup[];
}

interface Compiled {
  formCount: number;
  readonly buckets: Map<string, Bucket>;
  groups: readonly FormGroup[];
}

// A scrub of many texts passes the same list each time, so each list compiles once. The scrub's list
// of every known value only grows, so a longer list compiles only its new forms.
const compiled = new WeakMap<readonly ValueForm[], Compiled>();

export function resolvePatternSet(forms: readonly ValueForm[]): PatternSet {
  const fresh: Compiled = { formCount: 0, buckets: new Map<string, Bucket>(), groups: [] };
  const known = compiled.get(forms) ?? fresh;

  if (known.formCount === forms.length) {
    return known;
  }

  const added = new Map<Bucket, ValueForm[]>();

  for (const form of forms.slice(known.formCount)) {
    const key = `${String(form.isEncoded)}/${form.pattern.flags}`;

    const bucket = known.buckets.get(key) ?? {
      isEncoded: form.isEncoded,
      flags: form.pattern.flags,
      groups: [],
    };

    const listed = added.get(bucket) ?? [];

    listed.push(form);
    known.buckets.set(key, bucket);
    added.set(bucket, listed);
  }

  for (const [bucket, listed] of added) {
    // the last group may have room, so it is built again with the new forms
    const kept = bucket.groups.slice(-1).flatMap((group) => group.forms);
    const groups = collectGroups(bucket, [...kept, ...listed]);

    // replaced only once the new groups are built, so a failure to build one loses no form
    bucket.groups.splice(-1, 1, ...groups);
  }

  known.formCount = forms.length;
  known.groups = [...known.buckets.values()].flatMap((bucket) => bucket.groups);

  compiled.set(forms, known);

  return known;
}

// Measured with 3,000 forms: a group of 64 scans 4 KB fastest, and a larger one compiles slower.
const GROUP_SIZE = 64;

// Bun 1.5 refuses a pattern of about 1,200,000 characters. A token of 2,000 characters takes 180,000
// in its escaped form.
const GROUP_LENGTH = 300_000;

function collectGroups(bucket: Bucket, forms: readonly ValueForm[]): readonly FormGroup[] {
  const runs: ValueForm[][] = [];
  let length = 0;

  for (const form of forms) {
    const run = runs.at(-1);

    length += form.pattern.source.length;

    if (run === undefined || run.length === GROUP_SIZE || length > GROUP_LENGTH) {
      runs.push([form]);

      length = form.pattern.source.length;
    } else {
      run.push(form);
    }
  }

  return runs.map((run) => ({
    any: new RegExp(run.map((form) => `(?:${form.pattern.source})`).join('|'), bucket.flags),
    forms: run,
    isEncoded: bucket.isEncoded,
  }));
}
