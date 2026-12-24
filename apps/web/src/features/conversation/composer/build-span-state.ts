import type { InputSelection, PendingInput, Span, SpanSource, SpanState } from './types.ts';

// Maps the edit that the text shows onto the spans. When the browser's input event is missing or names
// another place, the letters that changed say where, and pasted text among them must never read as
// typed.
export function buildSpanState(
  state: SpanState,
  pending: PendingInput | undefined,
  text: string,
): SpanState {
  const source = pending?.source ?? 'restored';
  const hadOthersWords = state.hadOthersWords || source === 'pasted' || source === 'dropped';
  const picked = pickEdit(state, text, pending);
  const edit = picked.edit;
  const takesOthersWords = hasOthersWords(state.spans, edit);
  const isRewrite = pending?.isRewrite === true;

  // A marked part stays out until the rewrite puts letters back, in however many steps.
  const hasTakenOthersWords =
    isRewrite && edit.inserted === 0 && (takesOthersWords || state.hasTakenOthersWords === true);

  const spans = state.spans.flatMap((span) => splitSpan(span, edit));

  if (edit.inserted > 0) {
    spans.push({
      end: edit.at + edit.inserted,
      source: pickInsertedSource(source, {
        hadOthersWords,
        hidesOthersWords:
          (!picked.isOwnText && takesOthersWords) ||
          (isRewrite && state.hasTakenOthersWords === true),
      }),
      start: edit.at,
    });
  }

  return {
    spans: mergeSpans(spans),
    text,
    hadOthersWords,
    ...(hasTakenOthersWords ? { hasTakenOthersWords } : {}),
  };
}

interface Edit {
  readonly at: number;
  readonly inserted: number;
  readonly removed: number;
}

interface PickedEdit {
  readonly edit: Edit;

  // you wrote all of it over what was selected, so nothing that was there still stands in it
  readonly isOwnText: boolean;
}

function pickEdit(state: SpanState, after: string, pending: PendingInput | undefined): PickedEdit {
  const before = state.text;
  const edit = planEdit(before, after, pending?.selection ?? null);

  if (pending === undefined || !isEditAtSelection(edit, pending.selection)) {
    return { edit: planEdit(before, after, null), isOwnText: false };
  }

  return pending.isRewrite && hasOthersWords(state.spans, edit)
    ? { edit: planEditWithin(before, after, edit), isOwnText: false }
    : { edit, isOwnText: true };
}

function planEdit(before: string, after: string, selection: InputSelection | null): Edit {
  const shorter = Math.min(before.length, after.length);
  const prefixBound = Math.min(shorter, selection?.start ?? shorter);
  const suffixBound = Math.min(shorter, before.length - (selection?.end ?? 0));

  if (selection?.backward === true) {
    const suffix = countSuffix(before, after, suffixBound);

    return buildEdit(before, after, {
      prefix: countPrefix(before, after, Math.min(prefixBound, shorter - suffix)),
      suffix,
    });
  }

  const prefix = countPrefix(before, after, prefixBound);

  return buildEdit(before, after, {
    prefix,
    suffix: countSuffix(before, after, Math.min(suffixBound, shorter - prefix)),
  });
}

function countSuffix(before: string, after: string, limit: number): number {
  let length = 0;

  while (
    length < limit &&
    before[before.length - 1 - length] === after[after.length - 1 - length]
  ) {
    length += 1;
  }

  return length > 0 &&
    (isLowSurrogateAt(before, before.length - length) ||
      isLowSurrogateAt(after, after.length - length))
    ? length - 1
    : length;
}

// codePointAt returns a low surrogate's own value, because the surrogate does not start a pair.
function isLowSurrogateAt(text: string, index: number): boolean {
  const code = text.codePointAt(index) ?? 0;

  return code >= 0xdc_00 && code <= 0xdf_ff;
}

interface Shared {
  readonly prefix: number;
  readonly suffix: number;
}

function buildEdit(before: string, after: string, shared: Shared): Edit {
  return {
    at: shared.prefix,
    inserted: after.length - shared.prefix - shared.suffix,
    removed: before.length - shared.prefix - shared.suffix,
  };
}

function countPrefix(before: string, after: string, limit: number): number {
  let length = 0;

  while (length < limit && before[length] === after[length]) {
    length += 1;
  }

  return length > 0 && (isLowSurrogateAt(before, length) || isLowSurrogateAt(after, length))
    ? length - 1
    : length;
}

function isEditAtSelection(edit: Edit, selection: InputSelection): boolean {
  return (
    edit.inserted === 0 || (edit.at === selection.start && edit.at + edit.removed === selection.end)
  );
}

function hasOthersWords(spans: readonly Span[], edit: Edit): boolean {
  return spans.some(
    (span) =>
      edit.removed > 0 &&
      span.source !== 'typed' &&
      span.start < edit.at + edit.removed &&
      span.end > edit.at,
  );
}

// The letters that a rewrite changed, among those it selected.
function planEditWithin(before: string, after: string, edit: Edit): Edit {
  const inner = planEdit(
    before.slice(edit.at, edit.at + edit.removed),
    after.slice(edit.at, edit.at + edit.inserted),
    null,
  );

  return { ...inner, at: edit.at + inner.at };
}

function splitSpan(span: Readonly<Span>, edit: Edit): Span[] {
  const removedEnd = edit.at + edit.removed;
  const shift = edit.inserted - edit.removed;

  if (span.end <= edit.at) {
    return [span];
  }

  if (span.start >= removedEnd) {
    return [{ ...span, end: span.end + shift, start: span.start + shift }];
  }

  const head = span.start < edit.at ? [{ ...span, end: edit.at }] : [];

  const tail =
    span.end > removedEnd
      ? [{ ...span, end: span.end + shift, start: edit.at + edit.inserted }]
      : [];

  return [...head, ...tail];
}

interface OthersWords {
  readonly hadOthersWords: boolean;

  // the change spans a marked part, whose words may still stand inside it
  readonly hidesOthersWords: boolean;
}

function pickInsertedSource(source: PendingInput['source'], others: OthersWords): SpanSource {
  if (source === 'restored') {
    return others.hadOthersWords ? 'pasted' : 'typed';
  }

  return source === 'typed' && others.hidesOthersWords ? 'pasted' : source;
}

function mergeSpans(spans: readonly Span[]): Span[] {
  const merged: { end: number; source: SpanSource; start: number }[] = [];

  for (const span of spans.toSorted((left, right) => left.start - right.start)) {
    const last = merged.at(-1);

    if (last?.source === span.source && last.end === span.start) {
      last.end = span.end;
    } else if (span.end > span.start) {
      merged.push({ ...span });
    }
  }

  return merged;
}
