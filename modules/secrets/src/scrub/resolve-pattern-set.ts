import { buildLiteralPattern } from './build-literal-pattern.ts';
import type { ValueForm } from './build-value-forms.ts';

export interface PatternGroup {
  readonly any: RegExp;
  readonly patterns: readonly RegExp[];

  // Its patterns find more than a bare value only in a text with a % or a +.
  readonly isEncoded: boolean;
}

// One global pattern per form, joined into groups. A group that finds nothing in a text rules out
// each of its patterns with one pass.
export interface PatternSet {
  readonly groups: readonly PatternGroup[];
}

// The patterns of one kind and one set of flags, since a group can't mix flags.
interface Bucket {
  readonly isEncoded: boolean;
  readonly flags: string;
  readonly groups: PatternGroup[];
}

interface Compiled {
  formCount: number;
  readonly buckets: Map<string, Bucket>;
  groups: readonly PatternGroup[];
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

  const added = new Map<Bucket, RegExp[]>();

  for (const form of forms.slice(known.formCount)) {
    if (form === '') {
      continue;
    }

    const entry = toPattern(form);
    const key = `${String(entry.isEncoded)}/${entry.pattern.flags}`;

    const bucket = known.buckets.get(key) ?? {
      isEncoded: entry.isEncoded,
      flags: entry.pattern.flags,
      groups: [],
    };

    const patterns = added.get(bucket) ?? [];

    patterns.push(entry.pattern);
    known.buckets.set(key, bucket);
    added.set(bucket, patterns);
  }

  for (const [bucket, patterns] of added) {
    // the last group may have room, so it is built again with the new patterns
    const kept = bucket.groups.splice(-1).flatMap((group) => group.patterns);

    bucket.groups.push(...collectGroups(bucket, [...kept, ...patterns]));
  }

  known.formCount = forms.length;
  known.groups = [...known.buckets.values()].flatMap((bucket) => bucket.groups);

  compiled.set(forms, known);

  return known;
}

function toPattern(form: Exclude<ValueForm, ''>): { pattern: RegExp; isEncoded: boolean } {
  if (typeof form === 'string') {
    return { pattern: makeGlobal(buildLiteralPattern(form)), isEncoded: false };
  }

  return form instanceof RegExp
    ? { pattern: makeGlobal(form), isEncoded: false }
    : { pattern: makeGlobal(form.encoded), isEncoded: true };
}

function makeGlobal(pattern: RegExp): RegExp {
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;

  return new RegExp(pattern.source, flags);
}

// Measured with 3,000 forms: a group of 64 scans 4 KB fastest, and a larger one compiles slower.
const GROUP_SIZE = 64;

function collectGroups(bucket: Bucket, patterns: readonly RegExp[]): readonly PatternGroup[] {
  const groups: PatternGroup[] = [];

  for (let start = 0; start < patterns.length; start += GROUP_SIZE) {
    const run = patterns.slice(start, start + GROUP_SIZE);

    groups.push({
      any: new RegExp(run.map((pattern) => `(?:${pattern.source})`).join('|'), bucket.flags),
      patterns: run,
      isEncoded: bucket.isEncoded,
    });
  }

  return groups;
}
