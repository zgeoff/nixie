import type { ActionResult, Issue } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { renderModelText } from '../../words/render/render-model-text.ts';
import { renderOutsideFields } from '../../words/render/render-outside-fields.ts';
import { renderOutsideText } from '../../words/render/render-outside-text.ts';
import { toSentenceStart } from '../../words/render/to-sentence-start.ts';
import { buildReplacedValue } from '../../words/translate/build-replaced-value.ts';
import type { MarkedWords, SchemaNode } from '../../words/types.ts';
import { GIVEN_UP_TEXT, UNKNOWN_SEND_TEXT } from '../constants.ts';
import type { WordingOptions } from '../types.ts';
import { pickAbandonedText } from './pick-abandoned-text.ts';
import { pickHoldText } from './pick-hold-text.ts';
import { renderInputIssues } from './render-input-issues.ts';
import { renderRefusal } from './render-refusal.ts';
import { renderWithNote } from './render-with-note.ts';

export interface ResultView {
  // The name the model calls the operation by.
  readonly toolName: string;

  // What the operation returned or refused with, as the model reads it.
  readonly value: unknown;

  // The names the input schema declares, which a refusal may repeat.
  readonly names: ReadonlySet<string>;

  // The input as the model sent it, and the schema the model reads for it, which word a refusal of
  // the input.
  readonly sentInput: unknown;
  readonly inputSchema: SchemaNode;

  // true when a server outside nixie wrote the schema, whose field names a refusal of the input holds.
  readonly isToolOutside: boolean;

  // The fence ID for text from outside nixie: a send's failure, and the value when isOutside.
  readonly fence: string;

  // true when the value the operation returned is text from outside nixie.
  readonly isOutside: boolean;

  // The fields of the value that hold text from outside nixie, when the rest is nixie's own.
  readonly outside: readonly MarkedWords[];
  readonly modelTexts?: readonly MarkedWords[];

  // The user's configured name.
  readonly ownerName: string;
  readonly wordRuling: NonNullable<WordingOptions['wordRuling']>;
}

export interface RenderedResult {
  readonly text: string;
  readonly isError: boolean;
}

// The text the model reads for one tool use. A call that waits tells the model so and gives it
// nothing more, so it never claims the action ran.
export function renderToolResult(result: ActionResult, view: ResultView): RenderedResult {
  invariant(result.kind !== 'diverged', 'a regular tool use passes no key, so it never diverges');

  const owner = view.ownerName;
  const ownerAtStart = toSentenceStart(owner);

  return match(result)
    .returnType<RenderedResult>()
    .with({ kind: 'done' }, () => ({ isError: false, text: renderValue(view) }))
    .with({ kind: 'refused' }, (refused) => ({ isError: true, text: renderRefused(refused, view) }))
    .with({ kind: 'asked' }, (asked) => ({ isError: false, text: renderAsked(asked, view) }))
    .with({ kind: 'denied' }, (denied) => ({
      isError: true,
      text:
        view.wordRuling(denied.reason, 'denied', ownerAtStart) ??
        `This call was refused, so it did not run: ${denied.reason.text}`,
    }))
    .with({ kind: 'rejected' }, (rejected) => ({
      isError: true,
      text:
        rejected.earlierShortID === undefined
          ? renderWithNote(`${ownerAtStart} declined this call, so it did not run.`, rejected.note)
          : `${ownerAtStart} declined this same call earlier in this run (\`${rejected.earlierShortID}\`), so nixie won't ask again. Do not propose it again.`,
    }))
    .with({ kind: 'withdrawn', by: { kind: 'changed' } }, () => ({
      isError: true,
      text: `What this call acts on changed before ${owner} answered, so it did not run. Look at it again, and make a new call if you still want it.`,
    }))
    .with({ kind: 'withdrawn', by: { kind: 'forget' } }, () => ({
      isError: true,
      text: `A record was forgotten before ${owner} answered, so it did not run.`,
    }))
    .with({ kind: 'withdrawn' }, () => ({
      isError: true,
      text: 'This call was withdrawn, so it did not run.',
    }))
    .with({ kind: 'expired', source: 'operation' }, () => ({
      isError: true,
      text: `The time this call was for passed before ${owner} answered, so it did not run.`,
    }))
    .with({ kind: 'expired' }, () => ({
      isError: true,
      text: `${ownerAtStart} did not answer in time, so this call did not run.`,
    }))
    .with({ kind: 'sending' }, (sending) => ({
      isError: false,
      text: renderSending(sending, owner),
    }))
    .with({ kind: 'sent' }, (sent) => renderSent(sent, view))
    .with({ kind: 'invalid' }, (invalid) => ({
      isError: true,
      text: renderInvalid(invalid.issues, view),
    }))
    .with({ kind: 'unreachable' }, () => ({
      isError: true,
      text: `You may not call ${view.toolName} here, so it did not run.`,
    }))
    .with({ kind: 'revoked' }, () => ({
      isError: true,
      text: 'You may no longer make this call, because the work that allowed it has stopped, so it did not run.',
    }))
    .with({ kind: 'failed' }, (failed) => ({
      isError: true,
      text: `The call failed: ${failed.reason}`,
    }))
    .with({ kind: 'stopped' }, () => ({
      isError: true,
      text: 'nixie is stopping, so the call did not run.',
    }))
    .exhaustive();
}

function renderValue(view: ResultView): string {
  const value = view.value;

  if (value === undefined) {
    return 'Done.';
  }

  if (view.isOutside) {
    return renderOutsideText(JSON.stringify(value), view.fence);
  }

  const modelBlocks = (view.modelTexts ?? [])
    .filter((slot) => slot.value !== '')
    .map((slot, index) => ({ slot, id: `${view.fence}-model-${String(index + 1)}` }));

  const shown =
    modelBlocks.length === 0
      ? value
      : buildReplacedValue(
          value,
          modelBlocks.map((block) => ({
            path: block.slot.path,
            value: `(text from a model, in the block ${block.id})`,
          })),
        );

  const rendered =
    view.outside.length === 0
      ? JSON.stringify(shown)
      : renderOutsideFields(shown, view.outside, view.fence);

  return [
    rendered,
    ...modelBlocks.map((block) => renderModelText(block.slot.value, block.id)),
  ].join('\n');
}

// Words from outside stay in their fence, so a refusal that holds any reads as its value.
function renderRefused(
  refused: Extract<ActionResult, { kind: 'refused' }>,
  view: ResultView,
): string {
  const isFenced = view.isOutside || view.outside.length > 0 || (view.modelTexts?.length ?? 0) > 0;

  const sentence = isFenced
    ? null
    : renderRefusal({
        refusal: refused.refusal,
        shown: view.value,
        sentence: refused.sentence,
        sentInput: view.sentInput,
      });

  return sentence ?? renderValue(view);
}

// The words for a call that waits, which name the question so the model can withdraw it.
function renderAsked(asked: Extract<ActionResult, { kind: 'asked' }>, view: ResultView): string {
  const waiting = `Waiting for ${view.ownerName}'s approval as \`${asked.shortID}\`. You can keep working; a message brings you the answer.`;

  if (asked.reason === undefined) {
    return waiting;
  }

  const why =
    view.wordRuling(asked.reason, 'held', toSentenceStart(view.ownerName)) ??
    renderWhy(asked.reason.text);

  return `${waiting} ${why}`;
}

// A send that asks partway gives whole sentences, and any other reason is a clause.
function renderWhy(reason: string): string {
  return /[.!?]$/u.test(reason) ? reason : `It asks because ${reason}.`;
}

function renderSending(
  sending: Extract<ActionResult, { kind: 'sending' }>,
  ownerName: string,
): string {
  const why = pickHoldText(sending.heldBy ?? [], ownerName);

  const standing =
    why === null
      ? 'No answer yet. You get it in a message when it comes'
      : `No answer yet, because ${why}. nixie goes on with it once that ends, and you get the answer in a message when it comes`;

  return `${standing}, so do not make this call again.`;
}

// What a send returned shows when its operation made no result of its own from it. No schema describes
// it, so all of it reads as outside text.
function renderSent(
  sent: Extract<ActionResult, { kind: 'sent' }>,
  view: ResultView,
): RenderedResult {
  return match(sent.outcome)
    .returnType<RenderedResult>()
    .with({ kind: 'done' }, (done) => ({
      isError: false,
      text: done.sent === null ? 'Done.' : renderOutsideText(JSON.stringify(done.sent), view.fence),
    }))
    .with({ kind: 'failed', mayHaveGone: true }, (failed) => ({
      isError: true,
      text: `${GIVEN_UP_TEXT} The last try ended with:\n${renderOutsideText(failed.reason, view.fence)}`,
    }))
    .with({ kind: 'failed', tooLate: true }, () => ({
      isError: true,
      text: 'The time to send this had passed, so it was not sent.',
    }))
    .with({ kind: 'failed' }, (failed) => ({
      isError: true,
      text: `The call failed:\n${renderOutsideText(failed.reason, view.fence)}`,
    }))
    .with({ kind: 'unknown' }, () => ({ isError: true, text: UNKNOWN_SEND_TEXT }))
    .with({ kind: 'abandoned' }, (abandoned) => ({
      isError: true,
      text:
        abandoned.mayHaveGone === true
          ? GIVEN_UP_TEXT
          : pickAbandonedText(abandoned.by, view.ownerName),
    }))
    .exhaustive();
}

function renderInvalid(issues: readonly Issue[], view: ResultView): string {
  const problems = renderInputIssues(issues, {
    value: view.sentInput,
    schema: view.inputSchema,
    names: view.names,
  });

  return view.isToolOutside
    ? `This call did not run, because its input doesn't fit this tool from outside nixie:\n${renderOutsideText(problems, view.fence)}`
    : `This call did not run, because its input doesn't fit:\n${problems}`;
}
