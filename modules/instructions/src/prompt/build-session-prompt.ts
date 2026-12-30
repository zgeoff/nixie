import invariant from 'tiny-invariant';
import type {
  FeaturePart,
  InstructionsOptions,
  PromptContexts,
  PromptEntry,
  PromptValues,
} from '../types.ts';
import { SAFETY_TEXT } from './safety-text.ts';

type SessionContext = PromptContexts['session'];

const sessionPaths = ['persona', 'owner.name'] as const;

// The prompt's own parts. A placement under one of these names would take that part's words or its turn
// in the order, so a distribution can't use them.
const OWN_PARTS = ['persona', 'conversation', 'placement', 'output', 'safetyDelivered', 'safety'];

export function buildSessionPrompt(
  options: Pick<InstructionsOptions, 'placements' | 'safetyDelivered'>,
): PromptEntry<SessionContext> {
  const placements = options.placements ?? {};
  const taken = Object.keys(placements).find((name) => OWN_PARTS.includes(name));

  invariant(
    taken === undefined,
    `the session prompt has its own part named ${taken}; give the placement a name other than ${OWN_PARTS.join(', ')}`,
  );

  const slots = Object.keys(placements).map((name) => `{{ parts.${name} }}`);

  return {
    paths: sessionPaths,
    buildValues: buildSessionValues,
    parts: {
      persona: {
        text: '{{ persona }}',
        suffix: '\n\n',
        isShown: (context) => context.persona.trim() !== '',
      },
      conversation: { text: '', suffix: '\n\n' },
      ...Object.fromEntries(
        Object.entries(placements).map(([name, placement]) => [name, buildFeaturePart(placement)]),
      ),
      placement: {
        text: `Where you put things:${slots.join('')}`,
        suffix: '\n\n',
        isShown: (context) =>
          Object.values(placements).some((placement) => isReached(placement, context.features)),
      },
      output: {
        text: "Only text written outside a tool call is sent to {{ owner.name }}. Your thinking is never sent. Before you report a message as lost, check the log. Text written before or between tool calls in a turn is sent, as well as the final text. At any moment, {{ owner.name }} can interrupt a turn with a new message. A reply that {{ owner.name }}'s message cut off never reached {{ owner.name }}: answer the message, and finish the cut answer only if it still matters.",
        suffix: '\n\n',
      },
      safetyDelivered: buildFeaturePart(options.safetyDelivered ?? { text: '', features: [] }),
      safety: {
        text: `${SAFETY_TEXT}{{ parts.safetyDelivered }}`,
      },
    },
    template:
      '{{ parts.persona }}{{ parts.conversation }}{{ parts.placement }}{{ parts.output }}{{ parts.safety }}',
  };
}

function buildSessionValues(context: SessionContext): PromptValues<typeof sessionPaths> {
  return { persona: context.persona.trim(), 'owner.name': context.owner.name };
}

function buildFeaturePart(part: FeaturePart) {
  return {
    text: part.text,
    isShown: (context: SessionContext) => isReached(part, context.features),
  };
}

function isReached(part: FeaturePart, features: readonly string[]): boolean {
  return part.features.some((feature) => features.includes(feature));
}
