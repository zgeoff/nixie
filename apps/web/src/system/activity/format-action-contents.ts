import type { OutputOf } from '@heynixie/contract';
import { P, isMatching, match } from 'ts-pattern';
import { describeUnfinished } from '../errors/describe-call-error.ts';
import { formatSentenceStart } from '../utils/format-sentence-start.ts';

type ReadAction = OutputOf<'kernel.result'>;

interface ContentsPart {
  // the field the text came from, or null for the rest of the value or for a whole one
  readonly label: string | null;
  readonly text: string;
}

export type Contents =
  | { readonly kind: 'sentence'; readonly text: string }
  | { readonly kind: 'parts'; readonly parts: readonly ContentsPart[] };

const MAY_BE_PRIVATE = 'This may hold words that the assistant marked private.';

// What an action was given and what came back, each as its text or as the reason it can't be shown.
// isOpened says that you opened the private words the read holds.
export function formatActionContents(
  read: ReadAction,
  isOpened: boolean,
): {
  readonly input: Contents;
  readonly result: Contents;
} {
  return {
    input: formatInput(read.input),
    result:
      read.input.kind === 'private' && canQuoteInput(read.result)
        ? toSentence(MAY_BE_PRIVATE)
        : formatResult(read.result, isOpened),
  };
}

function formatInput(input: ReadAction['input']): Contents {
  return match(input)
    .with({ kind: 'present' }, (present) => formatValue(present.value))
    .with({ kind: 'forgotten' }, () => toSentence('This was forgotten.'))
    .with({ kind: 'private' }, () => toSentence(MAY_BE_PRIVATE))
    .with({ kind: 'damaged' }, () => toSentence('This record is damaged.'))
    .exhaustive();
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

    return hasLines(field) ? [{ label: `${label}.text`, text: field.text }] : [];
  });

  const rest = entries
    .filter(([, field]) => typeof field !== 'string')
    .map(([label, field]) => [label, hasLines(field) ? omitText(field) : field] as const);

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

function hasLines(field: unknown): field is TextInField {
  return isMatching({ text: P.string.includes('\n') }, field);
}

function omitText(field: TextInField): Record<string, unknown> {
  return Object.fromEntries(Object.entries(field).filter(([label]) => label !== 'text'));
}

function toSentence(text: string): Contents {
  return { kind: 'sentence', text };
}

// Whether the ending gives a reason in the operation's own words, which may quote what it was given.
function canQuoteInput(result: ReadAction['result']): boolean {
  return match(result)
    .with({ kind: P.union('failed', 'refused', 'invalid') }, () => true)
    .with({ kind: 'sent', outcome: { kind: 'failed' } }, () => true)
    .otherwise(() => false);
}

// A result that is gone reads as failed, with the reason it is gone, so that reason stands alone and
// never as what went wrong when the action ran.
function formatResult(result: ReadAction['result'], isOpened: boolean): Contents {
  if (result === null) {
    return toSentence('This has not finished.');
  }

  if (!isOpened && isMatching({ kind: P.union('done', 'sent'), isPrivate: true }, result)) {
    return toSentence(MAY_BE_PRIVATE);
  }

  return match(result)
    .with({ kind: 'done' }, (done) => formatValue(done.value))
    .with({ kind: 'sent' }, (sent) =>
      match(sent.outcome)
        .with({ kind: 'done' }, (delivered) => formatValue(delivered.sent))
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
