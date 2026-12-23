import type { ActionResult } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { pickHoldText } from '../../loop/pick-hold-text.ts';
import { UNKNOWN_SEND_TEXT } from '../constants.ts';
import type { FieldSlot, SchemaNode } from '../types.ts';
import { renderConditionNotice } from './render-condition-notice.ts';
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
      text: withConditionNotice(
        `The owner's rules refuse this call: ${denied.reason.text}`,
        denied.reason.detail,
      ),
    }))
    .with({ kind: 'rejected' }, (rejected) => ({
      isError: true,
      text:
        rejected.earlierShortID === undefined
          ? 'This call was rejected by the owner, so it did not run.'
          : `denied: the user declined this same action earlier in this run (\`${rejected.earlierShortID}\`), so it asks nothing more. Do not propose it again.`,
    }))
    .with({ kind: 'withdrawn' }, () => ({
      isError: true,
      text: 'This call was withdrawn before it ran, so it did not run.',
    }))
    .with({ kind: 'expired' }, () => ({
      isError: true,
      text: 'The owner did not answer in time, so this call did not run.',
    }))
    .with({ kind: 'sending' }, (sending) => ({ isError: false, text: renderSending(sending) }))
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

const EFFECTS = z.array(z.string());

const HELD = z.discriminatedUnion('by', [
  z.object({ by: z.literal('ask-rule'), rule: z.string(), effects: EFFECTS }),
  z.object({ by: z.literal('condition-error'), rule: z.string(), effects: EFFECTS }),
  z.object({ by: z.literal('no-rule'), effects: EFFECTS }),
]);

const HELD_DETAIL = z.object({ held: HELD });

// v1's words for a call that waits, which name the question so the model can withdraw it.
function renderAsked(asked: Extract<ActionResult, { kind: 'asked' }>): string {
  const waiting = `Waiting for approval as \`${asked.shortID}\`. You can keep working; you will hear the answer in your inbox.`;

  if (asked.reason === undefined) {
    return waiting;
  }

  const held = HELD_DETAIL.safeParse(asked.reason.detail);

  const text = held.success
    ? `${waiting} ${renderHeld(held.data.held)}`
    : `${waiting} Held because ${asked.reason.text}.`;

  return withConditionNotice(text, asked.reason.detail);
}

// v1's sentence for each hold that v2 has too. A rule's name is the user's own, and an effect is a
// name from nixie's own list.
function renderHeld(held: z.output<typeof HELD>): string {
  const effects = held.effects.length === 0 ? 'none' : held.effects.join(', ');

  return match(held)
    .with(
      { by: 'ask-rule' },
      (rule) =>
        `Held by the rule \`${rule.rule}\`, which asks for calls with the effects ${effects}; an ask rule outranks any allow rule that also matches.`,
    )
    .with(
      { by: 'condition-error' },
      (rule) =>
        `Held because the condition of the rule \`${rule.rule}\` failed to run, so the call asks. Its effects are ${effects}.`,
    )
    .with(
      { by: 'no-rule' },
      () => `Held because no allow rule matched. The call's effects are ${effects}.`,
    )
    .exhaustive();
}

const CONDITION_ERROR = z.object({
  rule: z.string(),
  ruling: z.enum(['allow', 'ask', 'deny']),
  code: z.string(),
  missing: z.string().exactOptional(),
});

const FAILED_DETAIL = z.object({ conditionErrors: z.array(CONDITION_ERROR) });

// The notice takes a line of its own, because a refusal's text ends with no full stop.
function withConditionNotice(text: string, detail: unknown): string {
  const failed = FAILED_DETAIL.safeParse(detail);
  const notice = failed.success ? renderConditionNotice(failed.data.conditionErrors) : null;

  return notice === null ? text : `${text}\n${notice}`;
}

function renderSending(sending: Extract<ActionResult, { kind: 'sending' }>): string {
  const why = pickHoldText(sending.heldBy ?? []);

  const standing =
    why === null
      ? 'No answer yet. You get it in a message when it comes'
      : `Not sent yet, because ${why}. You get the answer in a message when it comes`;

  return `${standing}, so do not make this call again.`;
}

function renderSent(
  sent: Extract<ActionResult, { kind: 'sent' }>,
  view: ResultView,
): RenderedResult {
  return match(sent.outcome)
    .returnType<RenderedResult>()
    .with({ kind: 'done' }, () => ({ isError: false, text: 'Done.' }))
    .with({ kind: 'failed', mayHaveGone: true }, (failed) => ({
      isError: true,
      text: `There will be no further attempts. ${UNKNOWN_SEND_TEXT} The last try ended with:\n${renderUntrusted(failed.reason, view.fence)}`,
    }))
    .with({ kind: 'failed', tooLate: true }, () => ({
      isError: true,
      text: 'The time to send this had passed, so it was not sent.',
    }))
    .with({ kind: 'failed' }, (failed) => ({
      isError: true,
      text: `The call failed:\n${renderUntrusted(failed.reason, view.fence)}`,
    }))
    .with({ kind: 'unknown' }, () => ({ isError: true, text: UNKNOWN_SEND_TEXT }))
    .with({ kind: 'abandoned' }, (abandoned) => ({
      isError: true,
      text:
        abandoned.mayHaveGone === true
          ? `There will be no further attempts. ${UNKNOWN_SEND_TEXT}`
          : 'There will be no further attempts.',
    }))
    .exhaustive();
}
