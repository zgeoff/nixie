import type { RulingReason } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { renderConditionNotice } from './render-condition-notice.ts';

const EFFECTS = z.array(z.string());

const HELD = z.discriminatedUnion('by', [
  z.object({ by: z.literal('ask-rule'), rule: z.string(), effects: EFFECTS }),
  z.object({ by: z.literal('condition-error'), rule: z.string(), effects: EFFECTS }),
  z.object({ by: z.literal('no-rule'), effects: EFFECTS }),
]);

const HELD_DETAIL = z.object({ held: HELD });

const CONDITION_ERROR = z.object({
  rule: z.string(),
  ruling: z.enum(['allow', 'ask', 'deny']),
  code: z.string(),
  missing: z.string().exactOptional(),
});

const FAILED_DETAIL = z.object({ conditionErrors: z.array(CONDITION_ERROR) });

// Why the rules hold or refuse an action, as whoever asked for it reads it, with a line for the
// conditions that failed. null for a held action that no rule had a part in. ownerAtStart is the
// user's configured name as it opens a sentence.
export function renderHeld(
  reason: RulingReason,
  ruling: 'held' | 'denied',
  ownerAtStart: string,
): string | null {
  const failed = FAILED_DETAIL.safeParse(reason.detail);
  const notice = failed.success ? renderConditionNotice(failed.data.conditionErrors) : null;
  const held = HELD_DETAIL.safeParse(reason.detail);

  if (ruling === 'denied') {
    return withNotice(`${ownerAtStart}'s rules refuse this call: ${reason.text}`, notice);
  }

  if (held.success) {
    return withNotice(renderHold(held.data.held), notice);
  }

  return notice === null ? null : withNotice(`Held because ${reason.text}.`, notice);
}

// The notice takes a line of its own, because a refusal's text ends with no full stop.
function withNotice(text: string, notice: string | null): string {
  return notice === null ? text : `${text}\n${notice}`;
}

// A rule's name is the user's own, and an effect is a name from nixie's own list.
function renderHold(held: z.output<typeof HELD>): string {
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
