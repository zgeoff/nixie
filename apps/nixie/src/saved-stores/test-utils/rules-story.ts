import type { JsonObject } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { HOUR_MS, STORY_MARK, STORY_START_MS } from './constants.ts';
import { readStoryQuestion } from './read-story-question.ts';
import type { StoryNixie, StoryPart } from './types.ts';
import { writeStoryAnswer } from './write-story-answer.ts';
import { writeSuggestedRules } from './write-suggested-rules.ts';

// A condition is code, so each one holds the story's mark as a value that changes nothing.
const MARKED = `"${STORY_MARK}" != ""`;
const SMALL_RULE = { ruling: 'ask', effects: ['notebook.link'] };

const FULL_RULE = {
  name: 'orders for the greenhouse',
  ruling: 'allow',
  effects: ['notebook.write'],
  impact: {
    changesData: true,
    undoable: true,
    widensAccess: false,
    destinations: [{ kind: 'email', in: ['*@seeds.example'] }, { kind: 'host' }],
    price: { atMost: 40, over: 1 },
  },
  cause: ['tasks.run'],
  subjects: [{ type: 'tasks.task', id: 'greenhouse' }],
  uses: [{ type: 'skills.skill', in: ['skl_seed'] }, { type: 'skills.skill' }],
  actors: ['gardener'],
  checks: [
    { arg: 'title', op: 'eq', value: 'Seeds' },
    { arg: 'title', op: 'in', value: ['Seeds', 7, true] },
    { arg: 'title', op: 'matches', value: 'Seed*' },
    { arg: 'count', op: 'lt', value: 9 },
    { arg: 'count', op: 'gt', value: 1 },
  ],
  except: [{ effects: ['notebook.retire'], impact: { destinations: 'none' } }],
  expiresAtMs: STORY_START_MS + 9000 * HOUR_MS,
  condition: `now.getHours() > 8 && ${MARKED}`,
  note: 'once the shop is open',
};

// A rule that uses every field, one that lapsed, one put back, one forgotten, a mandate that was
// ended and one that ran out, the rules of a task that ended, and a rule that nixie suggested.
export const RULES_STORY: StoryPart = {
  feature: 'rules',
  write: async (nixie) => {
    await writeRule(nixie, FULL_RULE);

    const edited = await writeRule(nixie, { ...SMALL_RULE, name: 'compost' });

    await nixie.act('rules.change', {
      kind: 'edit',
      rule: edited.rule,
      base: edited.version,
      body: { ...SMALL_RULE, name: 'compost', effects: ['notebook.retire'] },
    });

    const widened = await writeRule(nixie, { ...SMALL_RULE, name: 'greenhouse orders' });

    await nixie.act('rules.change', {
      kind: 'edit',
      rule: widened.rule,
      base: widened.version,
      body: { ...FULL_RULE, name: 'greenhouse orders' },
    });

    nixie.addRead({ operation: 'rules.history', input: { rule: widened.rule } });

    const retired = await writeRule(nixie, { ...SMALL_RULE, name: 'old pots' });
    const restored = await writeRule(nixie, { ...SMALL_RULE, name: 'new pots' });

    await nixie.act('rules.change', { kind: 'retire', rule: retired.rule, base: retired.version });
    await nixie.act('rules.change', { kind: 'retire', rule: restored.rule, base: 1 });
    await nixie.act('rules.change', { kind: 'restore', rule: restored.rule, base: 1 });

    const forgotten = await writeRule(nixie, { ...SMALL_RULE, name: 'the surprise party' });

    await forgetRule(nixie, forgotten);

    await writeRule(nixie, {
      ...SMALL_RULE,
      name: 'no pruning in the frost',
      ruling: 'deny',
      expiresAtMs: STORY_START_MS + HOUR_MS,
    });

    nixie.advance(HOUR_MS);

    await nixie.runWorker('rules.rule-lapses');

    await nixie.act('rules.propose-mandate', {
      title: 'Seed notes today',
      rules: [
        { ruling: 'allow', effects: ['notebook.write'] },
        {
          ruling: 'allow',
          effects: ['notebook.edit'],
          condition: `now.getHours("UTC") < 17 && ${MARKED}`,
          note: 'before the evening',
        },
      ],
    });

    await nixie.act('rules.propose-mandate', {
      title: 'Bed notes for two hours',
      rules: [{ ruling: 'allow', effects: ['notebook.forget'] }],
      until: STORY_START_MS + 3 * HOUR_MS,
    });

    // The first mandate is ended early, and the second runs out.
    await writeMandateEnded(nixie, 'Seed notes today');

    nixie.advance(3 * HOUR_MS);

    await nixie.runWorker('rules.mandate-ends');

    await writeTaskRules(nixie);
    await writeSuggestedRules(nixie);
  },
  reads: [
    { operation: 'rules.list', input: { state: 'any' } },
    { operation: 'rules.list-standing', input: {} },
    {
      operation: 'rules.test',
      input: {
        draft: { body: { name: 'no links', ruling: 'deny', effects: ['notebook.link'] } },
        action: {
          operation: 'notebook.link',
          actorID: 'gardener',
          input: {},
          impact: { changesData: true, undoable: true, widensAccess: false, destinations: [] },
        },
      },
    },
  ],
};

const writtenRule = z.object({ rule: z.string(), version: z.int() });

type WrittenRule = z.output<typeof writtenRule>;

async function writeRule(nixie: StoryNixie, body: JsonObject): Promise<WrittenRule> {
  const written = await nixie.act('rules.change', { kind: 'write', body });

  return writtenRule.parse(written);
}

const listedRules = z.array(z.object({ rule: z.string(), item: z.string() }));

async function forgetRule(nixie: StoryNixie, written: WrittenRule): Promise<void> {
  const listed = await nixie.act('rules.list', {});

  const rule = listedRules.parse(listed).find((one) => one.rule === written.rule);

  invariant(rule !== undefined, 'the list holds the rule that was just written');

  await nixie.act('kernel.forget', { subject: { type: 'rules.rule', id: rule.item } });
}

const listedMandate = z.object({
  mandate: z.string().nullable(),
  title: z.string().nullable(),
});

const listedMandates = z.object({ mandates: z.array(listedMandate) });

async function writeMandateEnded(nixie: StoryNixie, title: string): Promise<void> {
  const listed = await nixie.act('rules.list-standing', {});

  const opened = listedMandates
    .parse(listed)
    .mandates.find((one) => one.title?.includes(title) === true);

  invariant(opened !== undefined, 'the list holds the mandate that was just opened');

  await nixie.act('rules.end-mandate', { mandate: opened.mandate });
}

const createdTask = z.object({ taskID: z.string() });

// A yes to the task's card adds an allow rule and excepts the task from an ask rule. The task's end
// takes both back.
async function writeTaskRules(nixie: StoryNixie): Promise<void> {
  await writeRule(nixie, { name: 'forgetting', ruling: 'ask', effects: ['notebook.forget'] });

  const created = await nixie.act('tasks.create', {
    name: 'Tidy the seed notes',
    brief: 'Forget the notes on old plantings.',
    ongoing: true,
    actions: ['notebook_forget'],
  });

  const taskID = createdTask.parse(created).taskID;

  await nixie.runWorker('rules.grant-offers');

  const card = await readStoryQuestion(nixie, 'Tidy the seed notes');

  await writeStoryAnswer(nixie, card, { choice: 'approve' });

  await nixie.act('tasks.stop', { taskID });
}
