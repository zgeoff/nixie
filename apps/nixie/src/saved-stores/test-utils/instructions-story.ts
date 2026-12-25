import { z } from 'zod';
import type { StoryNixie, StoryPart } from './types.ts';

// The persona written and edited, one prompt written and forgotten, and one with a part, two parts, a
// part put back, and a layout, each edit with a reason and without.
export const INSTRUCTIONS_STORY: StoryPart = {
  feature: 'instructions',
  write: async (nixie) => {
    await nixie.act('instructions.edit', {
      prompt: 'task',
      part: 'instructions',
      version: null,
      body: 'Plan the surprise party.',
    });

    await forgetOnlyPrompt(nixie);

    await nixie.act('instructions.edit', {
      prompt: 'task',
      part: '_template',
      version: null,
      body: 'You are {{ task.name }}. Leave the shed tidy.',
      reason: 'The shed was left open.',
    });

    await nixie.act('instructions.edit', { prompt: 'persona', version: null, body: 'Be brief.' });

    await nixie.act('instructions.edit', {
      prompt: 'persona',
      version: 1,
      changes: [{ find: 'brief', replace: 'kind' }],
      reason: 'Brief came out as cold.',
    });

    await nixie.act('instructions.edit', {
      prompt: 'session',
      part: 'conversation',
      version: null,
      body: 'Name each plant in full.',
    });

    await nixie.act('instructions.edit', {
      prompt: 'session',
      part: 'output',
      version: 1,
      append: ' Write in full sentences.',
    });

    await nixie.act('instructions.edit', {
      prompt: 'session',
      part: 'conversation',
      version: 2,
      reset: true,
    });

    // Last, so the read gives back an override that holds both.
    await nixie.act('instructions.edit', {
      prompt: 'session',
      part: '_template',
      version: 3,
      body: '{{ parts.output }}{{ parts.safety }}',
    });
  },
  reads: [
    { operation: 'instructions.list', input: {} },
    { operation: 'instructions.read', input: { prompt: 'persona' } },
    { operation: 'instructions.read', input: { prompt: 'session' } },
    { operation: 'instructions.read', input: { prompt: 'task' } },
    { operation: 'instructions.versions', input: { prompt: 'persona' } },
    { operation: 'instructions.versions', input: { prompt: 'session' } },
  ],
  dataKeys: ['payload.body.parts'],
};

const subjectRef = z.object({ type: z.string(), id: z.string() });
const changeRecord = z.object({ sources: z.tuple([subjectRef]) });
const forgotten = z.object({ erasedEvents: z.int().positive() });
const activityPage = z.object({ records: z.tuple([changeRecord]) });

// No instructions operation answers with a prompt's ID, so the forget takes it from the record of
// the edit that wrote it. The list of records leaves out a routine read.
async function forgetOnlyPrompt(nixie: StoryNixie): Promise<void> {
  const page = await nixie.act('kernel.activity', { newestFirst: true, limit: 1 });

  const [record] = activityPage.parse(page).records;
  const [subject] = record.sources;

  const forget = await nixie.act('kernel.forget', { subject });

  forgotten.parse(forget);
}
