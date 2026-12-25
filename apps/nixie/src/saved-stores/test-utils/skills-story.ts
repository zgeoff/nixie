import { z } from 'zod';
import { STORY_MARK } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';
import { writeStoryStep } from './write-story-step.ts';

const readSkill = z.object({ version: z.string() });

// A skill edited, one edited and retired, one replaced, one retired and restored, one retired and
// written again, one switched off, one switched off and on, and one forgotten.
export const SKILLS_STORY: StoryPart = {
  feature: 'skills',
  write: async (nixie) => {
    const files = [
      { path: 'SKILL.md', text: buildSkillText('seed-sowing', 'Sows a bed.') },
      { path: 'references/spacing.md', text: 'Peas want 5 cm.' },
    ];

    await writeStoryStep(nixie, 'applied', 'skills.write', { name: 'seed-sowing', files });

    const sown = await writeStoryStep(nixie, 'skill', 'skills.read', { name: 'seed-sowing' });

    await writeStoryStep(nixie, 'applied', 'skills.edit', {
      name: 'seed-sowing',
      version: readSkill.parse(sown).version,
      path: 'references/spacing.md',
      append: ' Beans want 15 cm.',
    });

    await writeSkill(nixie, 'pruning', 'Prunes the pear tree.');

    const pruned = await writeStoryStep(nixie, 'skill', 'skills.read', { name: 'pruning' });

    await writeStoryStep(nixie, 'applied', 'skills.edit', {
      name: 'pruning',
      version: readSkill.parse(pruned).version,
      body: 'Cut above a bud.',
    });

    await writeStoryStep(nixie, 'retired', 'skills.retire', { name: 'pruning' });
    await writeSkill(nixie, 'watering', 'Waters a bed.');

    const watered = await writeStoryStep(nixie, 'skill', 'skills.read', { name: 'watering' });

    await writeStoryStep(nixie, 'applied', 'skills.write', {
      name: 'watering',
      version: readSkill.parse(watered).version,
      files: [{ path: 'SKILL.md', text: buildSkillText('watering', 'Waters a bed at dawn.') }],
    });

    await writeSkill(nixie, 'composting', 'Turns the heap.');
    await writeStoryStep(nixie, 'retired', 'skills.retire', { name: 'composting' });
    await writeStoryStep(nixie, 'restored', 'skills.restore', { name: 'composting' });
    await writeSkill(nixie, 'mulching', 'Covers a bed.');
    await writeStoryStep(nixie, 'retired', 'skills.retire', { name: 'mulching' });
    await writeSkill(nixie, 'mulching', 'Covers a bed in autumn.');

    await nixie.act('skills.switch', { name: 'composting', isOn: false });
    await nixie.act('skills.switch', { name: 'watering', isOn: false });
    await nixie.act('skills.switch', { name: 'watering', isOn: true });

    await writeSkill(nixie, 'surprise-party', 'Plans a party.');
    await writeForgottenSkill(nixie, 'surprise-party');
  },
  reads: [
    { operation: 'skills.list', input: {} },
    { operation: 'skills.notices', input: {} },
    { operation: 'skills.read', input: { name: 'seed-sowing' } },
    {
      operation: 'skills.read',
      input: { name: 'seed-sowing', path: 'references/spacing.md' },
    },
    { operation: 'skills.read', input: { name: 'watering' } },
    { operation: 'skills.read', input: { name: 'composting' } },
    { operation: 'skills.read', input: { name: 'mulching' } },
    { operation: 'skills.read', input: { name: 'pruning' } },
    { operation: 'skills.read', input: { name: 'surprise-party' } },
  ],
  dataKeys: ['payload.body.files'],
};

// Holds the story's mark itself, because a skill's file must start with its front matter.
function buildSkillText(name: string, description: string): string {
  const marked = `${STORY_MARK} ${description} ${STORY_MARK}`;

  return `---\nname: ${name}\ndescription: ${marked}\n---\n${STORY_MARK} Go slowly. ${STORY_MARK}\n`;
}

async function writeSkill(nixie: StoryNixie, name: string, description: string): Promise<void> {
  await writeStoryStep(nixie, 'applied', 'skills.write', {
    name,
    files: [{ path: 'SKILL.md', text: buildSkillText(name, description) }],
  });
}

const subjectSchema = z.object({ type: z.string(), id: z.string() });
const record = z.object({ reads: z.tuple([subjectSchema]) });
const activityPage = z.object({ records: z.tuple([record]) });
const forgotten = z.object({ erasedEvents: z.int().positive() });

// No skills operation answers with a skill's ID, so the forget takes it from the record of the
// last write, which must be of this skill.
async function writeForgottenSkill(nixie: StoryNixie, name: string): Promise<void> {
  const page = await nixie.act('kernel.activity', { newestFirst: true, limit: 1 });

  const [newest] = activityPage.parse(page).records;
  const [subject] = newest.reads;

  const forget = await nixie.act('kernel.forget', { subject });

  forgotten.parse(forget);

  await writeStoryStep(nixie, 'not-listed', 'skills.read', { name });
}
