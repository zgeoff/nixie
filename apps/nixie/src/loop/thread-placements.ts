import type { InstructionsOptions } from '@heynixie/instructions';

// What the thread prompt says of this distribution's features. An override names a part by its key
// here, so a renamed or removed key puts the built-in prompt in place of a stored override that
// names it.
export const THREAD_PLACEMENTS = {
  placementMemory: {
    text: '\n- Store a fact in memory: something about {{ owner.name }}, a deal between you, something that happened, or something about you. One fact per item.',
    features: ['memory'],
    tools: ['memory_remember'],
  },
  placementTrigger: {
    text: '\n- Set a trigger with a note for anything owed by a time, theirs or yours.',
    features: ['threads'],
    tools: ['triggers_set'],
  },
  placementSkill: {
    text: '\n- Write a procedure into a skill for that job.',
    features: ['skills'],
    tools: ['skills_write'],
  },
  placementMoment: {
    text: "\n- Keep a stretch of the conversation as a moment when you'll want its exact words later.",
    features: ['moments'],
    tools: ['moments_keep'],
  },
  placementNote: {
    text: '\n- Write a note for research, a long thought, or a page you work from.',
    features: ['notebook'],
    tools: ['notebook_write'],
  },
} as const satisfies NonNullable<InstructionsOptions['threadPlacements']>;
