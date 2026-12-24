import { z } from 'zod';
import type { StoryNixie, StoryPart } from './types.ts';

// Only two prompts can hold an override, and a forgotten event gives no shape. So the edits of one
// override cover each mix of parts and template, and the first writes cover the two common ones.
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
      parts: { output: 'Write in full sentences.' },
      template: null,
      base: 1,
    });

    await nixie.act('instructions.change', {
      kind: 'override',
      prompt: 'session',
      parts: {},
      template: null,
      base: 2,
    });

    await nixie.act('instructions.change', {
      kind: 'override',
      prompt: 'session',
      parts: {},
      template: '{{ parts.conversation }}{{ parts.safety }}',
      base: 3,
    });

    // Last, so the read gives back an override that holds both.
    await nixie.act('instructions.change', {
      kind: 'override',
      prompt: 'session',
      parts: { conversation: 'Name each plant in full.', output: 'Write in full sentences.' },
      template: '{{ parts.conversation }}{{ parts.output }}{{ parts.safety }}',
      base: 4,
    });
  },
  reads: [{ operation: 'instructions.read', input: {} }],
  dataKeys: ['payload.body.parts', 'input.parts'],
};

const subjectRef = z.object({ type: z.string(), id: z.string() });
const changeRecord = z.object({ sources: z.tuple([subjectRef]) });
const forgotten = z.object({ erasedEvents: z.int().positive() });
const activityPage = z.object({ records: z.tuple([changeRecord]) });

// No instructions operation answers with a prompt's ID, so the forget takes it from the record of
// the change that wrote it. The list of records leaves out a routine read.
async function forgetOnlyPrompt(nixie: StoryNixie): Promise<void> {
  const page = await nixie.act('kernel.activity', { newestFirst: true, limit: 1 });

  const [record] = activityPage.parse(page).records;
  const [subject] = record.sources;

  const forget = await nixie.act('kernel.forget', { subject });

  forgotten.parse(forget);
}
