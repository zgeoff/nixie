import type { OutputOf } from '@heynixie/contract';
import { P, isMatching, match } from 'ts-pattern';
import { describeUnfinished } from '../errors/describe-request-error.ts';
import { formatSentenceStart } from '../utils/format-sentence-start.ts';

export type ReadAction = OutputOf<'kernel.result'>;

interface ContentsPart {
  // the field the text came from, or null for the rest of the value or for a whole one
  readonly label: string | null;
  readonly text: string;
}

export type Contents =
  | { readonly kind: 'sentence'; readonly text: string }
  | { readonly kind: 'json'; readonly text: string }
  | { readonly kind: 'parts'; readonly parts: readonly ContentsPart[] };

// What an action was given and what came back, each as its text or as the reason it can't be shown.
export function formatActionContents(
  read: ReadAction,
  isTool = false,
): {
  readonly input: Contents;
  readonly result: Contents;
} {
  return { input: formatInput(read.input, isTool), result: formatResult(read.result, isTool) };
}

function formatInput(input: ReadAction['input'], isTool: boolean): Contents {
  return match(input)
    .with({ kind: 'present' }, (present) =>
      isTool ? formatToolInput(present.value) : formatValue(present.value),
    )
    .with({ kind: 'forgotten' }, () => toSentence('This was forgotten.'))
    .with({ kind: 'damaged' }, () => toSentence('This record is damaged.'))
    .exhaustive();
}

export function formatToolInput(value: unknown): Contents {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return formatValue(value);
  }

  const entries: readonly (readonly [string, unknown])[] = Object.entries(value);

  return entries.length === 0
    ? formatValue(value)
    : {
        kind: 'parts',
        parts: entries.map(([label, field]) => ({
          label,
          text: typeof field === 'string' ? field : JSON.stringify(field, null, 2),
        })),
      };
}

export function formatToolResult(value: unknown): Contents {
  return typeof value === 'object' && value !== null
    ? { kind: 'json', text: JSON.stringify(value, null, 2) }
    : formatValue(value);
}

// Each text field on its own, so a program keeps its lines, and whatever else there is as JSON. The
// output of a program is a text inside a field, and keeps its lines too.
function formatValue(value: unknown): Contents {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { kind: 'parts', parts: [{ label: null, text: formatWhole(value) }] };
  }

  const entries: readonly (readonly [string, unknown])[] = Object.entries(value);

  const texts = entries.flatMap(([label, field]) => {
    if (typeof field === 'string') {
      return [{ label, text: field }];
    }

    return hasText(field) ? [{ label, text: field.text }] : [];
  });

  const rest = entries
    .filter(([, field]) => typeof field !== 'string')
    .map(([label, field]) => [label, hasText(field) ? omitText(field) : field] as const);

  return rest.length === 0 && texts.length > 0
    ? { kind: 'parts', parts: texts }
    : {
        kind: 'parts',
        parts: [
          ...texts,
          {
            label: texts.length === 0 ? null : 'Other values',
            text: formatWhole(Object.fromEntries(rest)),
          },
        ],
      };
}

function formatWhole(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }

  return value === null || value === undefined ? 'none' : JSON.stringify(value, null, 2);
}

interface TextInField {
  readonly text: string;
}

function hasText(field: unknown): field is TextInField {
  return isMatching({ text: P.string.minLength(1) }, field);
}

function omitText(field: TextInField): Record<string, unknown> {
  return Object.fromEntries(Object.entries(field).filter(([label]) => label !== 'text'));
}

function toSentence(text: string): Contents {
  return { kind: 'sentence', text };
}

// A result that is gone reads as failed, with the reason it is gone, so that reason stands alone and
// never as what went wrong when the action ran.
function formatResult(result: ReadAction['result'], isTool: boolean): Contents {
  if (result === null) {
    return toSentence('This has not finished.');
  }

  const formatReturned = isTool ? formatToolResult : formatValue;

  return match(result)
    .with({ kind: 'done' }, (done) => formatReturned(done.value))
    .with({ kind: 'sent' }, (sent) =>
      match(sent.outcome)
        .with({ kind: 'done' }, (delivered) => formatReturned(delivered.sent))
        .otherwise((outcome) => toSentence(describeUnfinished({ ...sent, outcome }))),
    )
    .with({ kind: 'sending', heldBy: P.array() }, () =>
      toSentence('nixie goes on with it once the hold ends.'),
    )
    .with({ kind: 'sending' }, () => toSentence('nixie is still sending it.'))
    .with({ kind: 'failed' }, (failed) => toSentence(toFullSentence(failed.reason)))
    .with({ kind: P.union('stopped', 'diverged') }, () => toSentence('This did not finish.'))
    .otherwise((unfinished) => toSentence(describeUnfinished(unfinished)));
}

function toFullSentence(reason: string): string {
  return reason === '' ? 'No reason given.' : `${formatSentenceStart(reason.replace(/\.$/u, ''))}.`;
}
