import type { ActionResult } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { UNKNOWN_SEND_TEXT } from '../constants.ts';
import type { FieldSlot, SchemaNode } from '../types.ts';
import { renderFenced } from './render-fenced.ts';
import { renderInputIssues } from './render-input-issues.ts';
import { renderOutsideFields } from './render-outside-fields.ts';

export interface ResultView {
  // The names the input schema declares, which a refusal may repeat.
  readonly names: ReadonlySet<string>;

  // The input as the model sent it, and the schema the model reads for it, which word a refusal of
  // the input.
  readonly sentInput: unknown;
  readonly inputSchema: SchemaNode;

  // The fence ID for text from outside nixie: a send's failure, and the value when isOutside.
  readonly fence: string;

  // true when the value the operation returned is text from outside nixie.
  readonly isOutside: boolean;

  // The fields of the value that hold text from outside nixie, when the rest is nixie's own.
  readonly outsideSlots: readonly FieldSlot[];
}

export interface RenderedResult {
  readonly text: string;
  readonly isError: boolean;
}

// The text the model reads for one tool use. A call that waits tells the model so and gives it
// nothing more, so it never claims the action ran.
export function renderToolResult(result: ActionResult, view: ResultView): RenderedResult {
  invariant(result.kind !== 'diverged', 'a regular tool use passes no key, so it never diverges');

  return match(result)
    .returnType<RenderedResult>()
    .with({ kind: 'done' }, (done) => ({ isError: false, text: renderValue(done.value, view) }))
    .with({ kind: 'refused' }, (refused) => ({
      isError: false,
      text: renderValue(refused.refusal, view),
    }))
    .with({ kind: 'asked' }, (asked) => ({ isError: false, text: renderAsked(asked) }))
    .with({ kind: 'denied' }, (denied) => ({
      isError: true,
      text: `The owner's rules refuse this call: ${denied.reason.text}`,
    }))
    .with({ kind: 'rejected' }, () => ({
      isError: true,
      text: 'This call was rejected by the owner, so it did not run.',
    }))
    .with({ kind: 'withdrawn' }, () => ({
      isError: true,
      text: 'This call was withdrawn before it ran, so it did not run.',
    }))
    .with({ kind: 'expired' }, () => ({
      isError: true,
      text: 'The owner did not answer in time, so this call did not run.',
    }))
    .with({ kind: 'sending' }, () => ({
      isError: false,
      text: 'No answer yet. You get it in a message when it comes, so do not make this call again.',
    }))
    .with({ kind: 'sent' }, (sent) => renderSent(sent, view))
    .with({ kind: 'invalid' }, (invalid) => ({
      isError: true,
      text: renderInputIssues(invalid.issues, {
        value: view.sentInput,
        schema: view.inputSchema,
        names: view.names,
      }),
    }))
    .with({ kind: 'unreachable' }, (unreachable) => ({
      isError: true,
      text: `You may not call ${unreachable.operation}.`,
    }))
    .with({ kind: 'revoked' }, () => ({
      isError: true,
      text: 'You may no longer make this call, because the work that allowed it has stopped.',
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

function renderValue(value: unknown, view: ResultView): string {
  if (value === undefined) {
    return 'Done.';
  }

  if (view.isOutside) {
    return renderUntrusted(JSON.stringify(value), view.fence);
  }

  return view.outsideSlots.length === 0
    ? JSON.stringify(value)
    : renderOutsideFields(value, view.outsideSlots, view.fence);
}

function renderUntrusted(text: string, fence: string): string {
  return renderFenced({ tag: 'tool-result', attributes: { source: 'untrusted' }, text, fence });
}

// v1's words for a call that waits, which name the question so the model can withdraw it.
function renderAsked(asked: Extract<ActionResult, { kind: 'asked' }>): string {
  const waiting = `Waiting for approval as \`${asked.shortID}\`. You can keep working; you will hear the answer in your inbox.`;

  return asked.reason === undefined ? waiting : `${waiting} Held because ${asked.reason.text}.`;
}

function renderSent(
  sent: Extract<ActionResult, { kind: 'sent' }>,
  view: ResultView,
): RenderedResult {
  return match(sent.outcome)
    .returnType<RenderedResult>()
    .with({ kind: 'done' }, () => ({ isError: false, text: 'Done.' }))
    .with({ kind: 'failed' }, (failed) => ({
      isError: true,
      text: `The call failed:\n${renderUntrusted(failed.reason, view.fence)}`,
    }))
    .with({ kind: 'unknown' }, () => ({ isError: true, text: UNKNOWN_SEND_TEXT }))
    .with({ kind: 'abandoned' }, () => ({
      isError: true,
      text: 'There will be no further attempts.',
    }))
    .exhaustive();
}
