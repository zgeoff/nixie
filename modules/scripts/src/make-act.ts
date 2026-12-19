import type { ActionResult, Issue, Listing } from '@heynixie/kernel';
import type { Want } from '@heynixie/replay';
import { z } from 'zod';
import { HELP } from './constants.ts';
import { renderHelp } from './render-help.ts';
import type { Became, ScriptWords } from './types.ts';

export interface ActParts {
  readonly listings: readonly Listing[];
  readonly words: ScriptWords;

  // As it was when the script started, so a time reads the same each time the script runs.
  readonly zone: string;
  readonly act: (key: string, operation: string, input: unknown) => Promise<ActionResult>;

  // What the script heard before, by key, and what became of it, without acting.
  readonly heard: ReadonlySet<string>;
  readonly findAction: (key: string, operation: string) => Promise<ActionResult | null>;
}

const HELP_INPUT = z.object({ area: z.string().optional() });

// Does one thing that a script wants, with its short IDs and times turned into nixie's own and back.
export function makeAct(parts: ActParts): (want: Want) => Promise<Became> {
  const byOperation = new Map(parts.listings.map((listing) => [listing.operation, listing]));

  return async (want) => {
    const input: unknown = JSON.parse(want.input);

    if (want.operation === HELP) {
      const area = HELP_INPUT.safeParse(input).data?.area ?? null;

      return buildOwn('done', {
        ok: true,
        value: renderHelp(parts.listings, area, parts.words, parts.zone),
      });
    }

    const listing = byOperation.get(want.operation);

    if (listing?.keepsResult === false) {
      return refuse(
        'refused',
        `nixie keeps no result of ${want.operation}, so no script can use it`,
      );
    }

    const key = `${want.operation}#${String(want.count)}`;
    const earlier = parts.heard.has(key) ? await parts.findAction(key, want.operation) : null;

    if (earlier !== null) {
      return readBecame(earlier, listing ?? { refusal: null, output: null }, parts);
    }

    // One that has gone since can still say what it became.
    if (listing === undefined) {
      const result = await parts.act(key, want.operation, input);

      return readBecame(result, { refusal: null, output: null }, parts);
    }

    const translated = await parts.words.resolveInput(listing.input, input, parts.zone);

    if (translated.kind === 'invalid') {
      return refuse('invalid', renderIssues(translated.issues));
    }

    const result = await parts.act(key, want.operation, translated.value);

    return readBecame(result, listing, parts);
  };
}

function buildOwn(kind: string, answer: NonNullable<Became['answer']>): Became {
  return { kind, answer, isKept: false, sources: [], isPrivate: false };
}

function refuse(kind: string, reason: string): Became {
  return buildOwn(kind, { ok: false, kind, reason });
}

interface ResultSchemas {
  readonly output: unknown;
  readonly refusal: unknown;
}

async function readBecame(
  result: ActionResult,
  schemas: ResultSchemas,
  parts: Pick<ActParts, 'words' | 'zone'>,
): Promise<Became> {
  const sources = 'sources' in result ? (result.sources ?? []) : [];
  const isPrivate = 'isPrivate' in result && result.isPrivate === true;
  const traced = { isKept: true, sources, isPrivate };

  if (result.kind === 'done') {
    const value = await parts.words.resolveOutput(schemas.output, result.value, parts.zone);

    return { ...traced, kind: 'done', answer: { ok: true, value: value ?? null } };
  }

  if (result.kind === 'asked') {
    return { ...traced, kind: 'waits for the user', answer: null };
  }

  if (result.kind === 'sending') {
    return { ...traced, kind: 'is on its way', answer: null };
  }

  if (result.kind === 'sent') {
    if (result.outcome.kind === 'unknown') {
      return { ...traced, kind: 'unknown', answer: null };
    }

    return result.outcome.kind === 'done'
      ? { ...traced, kind: 'done', answer: { ok: true, value: null } }
      : {
          ...traced,
          kind: result.outcome.kind,
          answer: {
            ok: false,
            kind: result.outcome.kind,
            reason: 'reason' in result.outcome ? result.outcome.reason : 'it was given up',
          },
        };
  }

  if (result.kind === 'invalid') {
    return refuse('invalid', renderIssues(result.issues));
  }

  if (result.kind === 'unreachable') {
    return refuse('unreachable', 'this script may not use it');
  }

  const reason = await readReason(result, schemas.refusal, parts);

  return { ...traced, kind: result.kind, answer: { ok: false, kind: result.kind, reason } };
}

function renderIssues(issues: readonly Pick<Issue, 'path' | 'message'>[]): string {
  return issues
    .map((issue) => `${issue.path.map(String).join('.') || 'the input'} ${issue.message}`)
    .join('; ');
}

async function readReason(
  result: ActionResult,
  schema: unknown,
  parts: Pick<ActParts, 'words' | 'zone'>,
): Promise<string> {
  if (result.kind === 'refused') {
    const shown = await parts.words.resolveOutput(schema, result.refusal, parts.zone);

    return result.sentence ?? JSON.stringify(shown);
  }

  if (result.kind === 'denied') {
    return result.reason.text;
  }

  if (result.kind === 'failed') {
    return result.reason;
  }

  return result.kind === 'rejected' ? (result.note ?? 'the user said no') : 'it did not run';
}
