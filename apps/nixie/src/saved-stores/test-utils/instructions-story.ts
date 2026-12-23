import { z } from 'zod';
import type { StoryNixie, StoryPart } from './types.ts';

// A persona and an override of the session prompt, each edited, and an override of the task prompt
// that was forgotten and written again.
export const INSTRUCTIONS_STORY: StoryPart = {
  feature: 'instructions',
  write: async (nixie) => {
    await nixie.act('instructions.change', {
      kind: 'override',
      prompt: 'task',
      parts: {},
      template: 'Plan the surprise party.',
      base: null,
    });

    await forgetOnlyPrompt(nixie);

    await nixie.act('instructions.change', {
      kind: 'override',
      prompt: 'task',
      parts: {},
      template: 'You are {{ task.name }}. Leave the shed tidy.',
      base: null,
    });

    await nixie.act('instructions.change', { kind: 'persona', text: 'Be brief.', base: null });
    await nixie.act('instructions.change', { kind: 'persona', text: 'Be kind.', base: 1 });

    await nixie.act('instructions.change', {
      kind: 'override',
      prompt: 'session',
      parts: { conversation: 'Name each plant in full.' },
      template: null,
      base: null,
    });

    await nixie.act('instructions.change', {
      kind: 'override',
      prompt: 'session',
      parts: { conversation: 'Name each plant in full.', output: 'Write in full sentences.' },
      template: '{{ parts.conversation }}{{ parts.output }}{{ parts.safety }}',
      base: 1,
    });

    await nixie.act('instructions.change', {
      kind: 'override',
      prompt: 'session',
      parts: { output: 'Write in full sentences.' },
      template: null,
      base: 2,
    });
  },
  reads: [{ operation: 'instructions.read', input: {} }],
  dataKeys: ['payload.body.parts', 'payload.input.parts'],
};

const subjectRef = z.object({ type: z.string(), id: z.string() });
const readRecord = z.object({ sources: z.tuple([subjectRef]) });
const activityPage = z.object({ records: z.tuple([readRecord]) });

// No instructions operation answers with a prompt's ID, so the forget takes it from the record of a
// read.
async function forgetOnlyPrompt(nixie: StoryNixie): Promise<void> {
  await nixie.act('instructions.read', {});

  const page = await nixie.act('kernel.activity', { newestFirst: true, limit: 1 });

  const [record] = activityPage.parse(page).records;
  const [subject] = record.sources;

  await nixie.act('kernel.forget', { subject });
}
