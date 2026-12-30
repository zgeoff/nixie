import invariant from 'tiny-invariant';
import type { InstructionsOptions, PromptShape } from '../types.ts';
import { SAFETY_TEXT } from './safety-text.ts';

// The prompt's own parts. A placement under one of these names would take that part's words or its turn
// in the order, so a distribution can't use them.
const OWN_PARTS = ['persona', 'conversation', 'placement', 'output', 'safetyDelivered', 'safety'];

// No model reads this prompt any more. The user can still read and reset the edits they made to it.
export function buildSessionPrompt(
  options: Pick<InstructionsOptions, 'placements' | 'safetyDelivered'>,
): PromptShape {
  const placements = options.placements ?? {};
  const taken = Object.keys(placements).find((name) => OWN_PARTS.includes(name));

  invariant(
    taken === undefined,
    `the session prompt has its own part named ${taken}; give the placement a name other than ${OWN_PARTS.join(', ')}`,
  );

  const slots = Object.keys(placements).map((name) => `{{ parts.${name} }}`);

  return {
    paths: ['persona', 'owner.name'],
    parts: {
      persona: { text: '{{ persona }}' },
      conversation: { text: '' },
      ...Object.fromEntries(
        Object.entries(placements).map(([name, placement]) => [name, { text: placement.text }]),
      ),
      placement: { text: `Where you put things:${slots.join('')}` },
      output: {
        text: "Only text written outside a tool call is sent to {{ owner.name }}. Your thinking is never sent. Before you report a message as lost, check the log. Text written before or between tool calls in a turn is sent, as well as the final text. At any moment, {{ owner.name }} can interrupt a turn with a new message. A reply that {{ owner.name }}'s message cut off never reached {{ owner.name }}: answer the message, and finish the cut answer only if it still matters.",
      },
      safetyDelivered: { text: options.safetyDelivered?.text ?? '' },
      safety: {
        text: `${SAFETY_TEXT}{{ parts.safetyDelivered }}`,
      },
    },
    template:
      '{{ parts.persona }}{{ parts.conversation }}{{ parts.placement }}{{ parts.output }}{{ parts.safety }}',
  };
}
