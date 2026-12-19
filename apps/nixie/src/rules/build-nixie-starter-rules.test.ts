import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { toThreadRef } from '@heynixie/agent';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { buildFakeCodeSandboxes, runFakeLines } from '@heynixie/code/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { ruleBodySchema } from '@heynixie/rules';
import type { RuleBody } from '@heynixie/rules';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';

async function setupTest(replies: readonly ScriptedReply[] = []) {
  const fake = buildFakeCodeSandboxes(runFakeLines);

  const testHost = await startAssistantTestHost(replies, {
    codeRunner: { sandboxes: fake.sandboxes, image: 'code-test' },
  });

  const nixie = testHost.nixie;
  const cause = [toThreadRef(CONVERSATION_THREAD_ID)];

  return {
    requests: testHost.scripted.requests,
    retireRule: async (name: string) => {
      const listed = await nixie.you.act('rules.list', {});

      invariant(listed.kind === 'done', `the rules list ended ${listed.kind}`);

      const rule = listed.value.find((candidate) => candidate.body?.name === name);

      invariant(rule !== undefined, `no rule is named ${name}`);

      return nixie.you.act('rules.change', { kind: 'retire', rule: rule.rule, base: rule.version });
    },
    writeRule: (body: RuleBody) => nixie.you.act('rules.change', { kind: 'write', body }),
    writeNote: (title: string) =>
      nixie.host
        .capability(nixie.actors.assistant, ['notebook.write'], { cause })
        .act('notebook.write', { title, body: 'Sow in rows.' }),
    writeSkill: (text: string) =>
      nixie.host
        .capability(nixie.actors.assistant, ['skills.write'], { cause })
        .act('skills.write', {
          name: 'garden',
          files: [{ path: 'SKILL.md', text }],
        }),
    ownerWriteSkill: (text: string) =>
      nixie.you.act('skills.write', { name: 'garden', files: [{ path: 'SKILL.md', text }] }),
    post: (text: string) => nixie.you.act('conversation.post', { text }),
    actAsAssistant: (
      operation: 'tasks.start' | 'notebook.retire' | 'conversation.post',
      input: unknown,
    ) =>
      nixie.host
        .capability(nixie.actors.assistant, [operation], { cause })
        .actUnchecked(operation, input),
    runCode: (threadID: string, program: string) =>
      nixie.host
        .capability(nixie.actors.assistant, ['code.run'], { cause: [toThreadRef(threadID)] })
        .act('code.run', { language: 'bash', program }),
    readQuestions: (state: 'open' | 'answered') => nixie.you.act('kernel.questions', { state }),
    stop: () => nixie.stop(),

    // The name of each data file, and the files that hold each text.
    readDataFileHolders: (
      texts: Readonly<Record<string, string>>,
    ): Readonly<Record<string, readonly string[]>> => {
      const files = readdirSync(testHost.folder).map((name) => ({
        name,
        text: readFileSync(join(testHost.folder, name)).toString('latin1'),
      }));

      return {
        names: files.map((entry) => entry.name),
        ...Object.fromEntries(
          Object.entries(texts).map(([key, text]) => [
            key,
            files.filter((entry) => entry.text.includes(text)).map((entry) => entry.name),
          ]),
        ),
      };
    },
    approveOpenQuestion: async () => {
      const questions = await nixie.you.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);

      const [question] = questions.value;

      invariant(question?.description.kind === 'drawn', 'one open question has its description');

      return nixie.you.act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
      });
    },
  };
}

test.each([
  { ruling: 'allow', cause: 'threads.thread', result: 'done' },
  { ruling: 'allow', cause: 'tasks.run', result: 'asked' },
  { ruling: 'deny', cause: 'threads.thread', result: 'denied' },
  { ruling: 'deny', cause: 'tasks.run', result: 'asked' },
] as const)(
  'it answers $result to the assistant writing a skill from the conversation under your $ruling rule for $cause, once the starter rule that allows it is retired',
  async (row) => {
    const ctx = await setupTest();
    const retired = await ctx.retireRule('skills');

    const rule = await ctx.writeRule({
      name: 'skill writes',
      ruling: row.ruling,
      effects: ['skills.write'],
      cause: [row.cause],
    });

    invariant(retired.kind === 'done' && rule.kind === 'done', 'the rule changes ran');

    const written = await ctx.writeSkill(
      '---\nname: garden\ndescription: Times the watering.\n---\nWater before nine.\n',
    );

    expect(written).toMatchObject({ kind: row.result });
  },
);

test('it holds a skill the model writes under your ask rule, and runs its read in the same turn', async () => {
  const ctx = await setupTest([
    {
      calls: [
        {
          name: 'skills_write',
          input: {
            name: 'garden',
            files: [
              {
                path: 'SKILL.md',
                text: '---\nname: garden\ndescription: Times the watering.\n---\nWater before nine.\n',
              },
            ],
          },
        },
        { name: 'skills_read', input: { name: 'garden' } },
      ],
      stop: 'calls',
    },
    { text: 'I asked you about the new version.' },
  ]);

  const written = await ctx.ownerWriteSkill(
    '---\nname: garden\ndescription: Times the watering.\n---\nWater after six.\n',
  );

  invariant(written.kind === 'done', `the owner's skill write ended ${written.kind}`);

  await ctx.writeRule({ name: 'ask skills', ruling: 'ask', effects: ['skills.write'] });
  await ctx.post('Change the garden skill to water before nine.');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  expect(ctx.requests[1]?.messages.slice(-2)).toStrictEqual([
    expect.objectContaining({
      name: 'skills_write',
      text: expect.stringMatching(/^This call has not run\. It waits for the owner's approval/u),
    }),
    expect.objectContaining({
      name: 'skills_read',
      text: expect.stringContaining('Water after six.'),
    }),
  ]);
});

test('it lets the assistant start, message, schedule and stop tasks, and keep its skills and notes, without asking', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeNote('Garlic');
  const second = await ctx.writeNote('Onions');

  invariant(first.kind === 'done' && second.kind === 'done', 'the notes are written');

  const skill = await ctx.writeSkill(
    '---\nname: garden\ndescription: Times the watering.\n---\nWater before nine.\n',
  );

  const started = await ctx.actAsAssistant('tasks.start', {
    name: 'Compare kettles',
    brief: 'Compare three kettles.',
  });

  const retired = await ctx.actAsAssistant('notebook.retire', {
    noteID: second.value.noteID,
  });

  const questions = await ctx.readQuestions('open');

  expect([skill.kind, started.kind, retired.kind]).toStrictEqual(['done', 'done', 'done']);
  expect(questions).toMatchObject({ kind: 'done', value: [] });
});

test("it offers a rule on the card of what can't be undone and no rule allows, and runs the next one once you save it", async () => {
  const ctx = await setupTest();

  await ctx.retireRule('tasks');

  const start = (name: string) =>
    ctx.actAsAssistant('tasks.start', { name, brief: 'Compare three of them.' });

  const asked = await start('Compare kettles');
  const questions = await ctx.readQuestions('open');

  invariant(questions.kind === 'done', 'the questions are read');

  const [question] = questions.value;

  invariant(question?.reason.kind === 'ruling', 'a ruling raised the question');

  const offer = z.object({ always: ruleBodySchema }).parse(question.reason.reason.detail);

  await ctx.writeRule(offer.always);

  const next = await start('Compare toasters');

  expect([asked.kind, next.kind]).toStrictEqual(['asked', 'done']);
});

test("it asks before the assistant does what can't be undone and v1 allowed nowhere", async () => {
  const ctx = await setupTest();
  const asked = await ctx.actAsAssistant('conversation.post', { text: 'Hello.' });

  expect(asked.kind).toBe('asked');
});

test('it runs a call you approve after you wrote a deny rule for it while it waited, since your answer is the latest word, and refuses the next one', async () => {
  const ctx = await setupTest([{ text: 'The skill is saved.' }]);

  await ctx.writeRule({ name: 'ask skills', ruling: 'ask', effects: ['skills.write'] });

  const asked = await ctx.writeSkill(
    '---\nname: garden\ndescription: Times the watering.\n---\nWater before nine.\n',
  );

  invariant(asked.kind === 'asked', `the skill write ended ${asked.kind}`);

  const rule = await ctx.writeRule({
    name: 'no skill writes',
    ruling: 'deny',
    effects: ['skills.write'],
  });

  invariant(rule.kind === 'done', `the rule write ended ${rule.kind}`);

  const approved = await ctx.approveOpenQuestion();

  const next = await ctx.writeSkill(
    '---\nname: garden\ndescription: Times the watering.\n---\nWater after six.\n',
  );

  expect({ approved, next }).toMatchObject({
    approved: { kind: 'done', value: { kind: 'answered', result: { kind: 'done' } } },
    next: { kind: 'denied' },
  });
});

test.each(['conversation', 'tasks/gardenrun1'])(
  'it runs the code the assistant runs in the %s thread under the rule that allows undoable changes inside nixie',
  async (threadID) => {
    const ctx = await setupTest();
    const ran = await ctx.runCode(threadID, 'echo sprouted');

    expect(ran).toMatchObject({ kind: 'done', value: { kind: 'ran', stdout: 'sprouted\n' } });
  },
);

test('it keeps the words of the rule that held a call, and the card it drew, out of the data files while nixie runs', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({
    name: 'sentinel-rule-4417',
    note: 'sentinel-note-8290',
    ruling: 'ask',
    effects: ['notebook.write'],
    cause: ['threads.thread'],
  });

  const written = await ctx.writeNote('sentinel-title-5512');

  expect({
    written: written.kind,
    files: ctx.readDataFileHolders({
      ruleName: 'sentinel-rule-4417',
      ruleNote: 'sentinel-note-8290',
      title: 'sentinel-title-5512',
      raisedKind: 'kernel.question-raised',
    }),
  }).toStrictEqual({
    written: 'asked',
    files: {
      names: expect.arrayContaining(['nixie.db', 'nixie.db-wal']),
      ruleName: [],
      ruleNote: [],
      title: [],
      raisedKind: expect.arrayContaining(['nixie.db-wal']),
    },
  });
});

test('it keeps the words of the rule that held a call, and the card it drew, out of the data files after stop', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({
    name: 'sentinel-rule-6120',
    note: 'sentinel-note-6121',
    ruling: 'ask',
    effects: ['notebook.write'],
    cause: ['threads.thread'],
  });

  await ctx.writeNote('sentinel-title-6122');
  await ctx.stop();

  expect(
    ctx.readDataFileHolders({
      ruleName: 'sentinel-rule-6120',
      ruleNote: 'sentinel-note-6121',
      title: 'sentinel-title-6122',
      raisedKind: 'kernel.question-raised',
    }),
  ).toStrictEqual({
    names: expect.arrayContaining(['nixie.db']),
    ruleName: [],
    ruleNote: [],
    title: [],
    raisedKind: ['nixie.db'],
  });
});

test('it shows the owner the rule that held a call and the card it drew', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({
    name: 'hedges',
    note: 'only in spring',
    ruling: 'ask',
    effects: ['notebook.write'],
    cause: ['threads.thread'],
  });

  await ctx.writeNote('Prune the hedges');

  const questions = await ctx.readQuestions('open');

  expect(questions).toMatchObject({
    kind: 'done',
    value: [
      {
        operation: 'notebook.write',
        reason: {
          kind: 'ruling',
          reason: {
            text: expect.stringContaining(
              'the rule hedges asks before notebook.write (only in spring)',
            ),
          },
        },
        description: {
          kind: 'drawn',
          value: {
            fields: [
              { label: 'Title', value: 'Prune the hedges' },
              { label: 'Text', value: 'Sow in rows.' },
            ],
          },
        },
      },
    ],
  });
});

test.each([
  { ruling: 'deny', result: 'denied' },
  { ruling: 'allow', result: 'done' },
] as const)(
  'it keeps the words of your $ruling rule out of the data files once the call it ruled is $result',
  async (row) => {
    const ctx = await setupTest();

    await ctx.writeRule({
      name: 'sentinel-rule-7301',
      note: 'sentinel-note-7302',
      ruling: row.ruling,
      effects: ['notebook.write'],
      cause: ['threads.thread'],
    });

    const written = await ctx.writeNote('sentinel-title-7303');

    await ctx.stop();

    expect({
      written: written.kind,
      files: ctx.readDataFileHolders({
        ruleName: 'sentinel-rule-7301',
        ruleNote: 'sentinel-note-7302',
        title: 'sentinel-title-7303',
      }),
    }).toStrictEqual({
      written: row.result,
      files: { names: expect.arrayContaining(['nixie.db']), ruleName: [], ruleNote: [], title: [] },
    });
  },
);

test('it keeps the words of your ask rule and its card out of the data files once you approve the call', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({
    name: 'sentinel-rule-7401',
    note: 'sentinel-note-7402',
    ruling: 'ask',
    effects: ['notebook.write'],
    cause: ['threads.thread'],
  });

  await ctx.writeNote('sentinel-title-7403');

  const answered = await ctx.approveOpenQuestion();

  await ctx.stop();

  expect({
    answered: answered.kind,
    files: ctx.readDataFileHolders({
      ruleName: 'sentinel-rule-7401',
      ruleNote: 'sentinel-note-7402',
      title: 'sentinel-title-7403',
    }),
  }).toStrictEqual({
    answered: 'done',
    files: { names: expect.arrayContaining(['nixie.db']), ruleName: [], ruleNote: [], title: [] },
  });
});

test('it shows you the rule and the card of a call you approved, with the answer', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({
    name: 'hedges',
    note: 'only in spring',
    ruling: 'ask',
    effects: ['notebook.write'],
    cause: ['threads.thread'],
  });

  await ctx.writeNote('Prune the hedges');
  await ctx.approveOpenQuestion();

  const questions = await ctx.readQuestions('answered');

  expect(questions).toMatchObject({
    kind: 'done',
    value: [
      {
        operation: 'notebook.write',
        reason: {
          kind: 'ruling',
          reason: { text: 'the rule hedges asks before notebook.write (only in spring)' },
        },
        description: {
          kind: 'drawn',
          value: {
            fields: [
              { label: 'Title', value: 'Prune the hedges' },
              { label: 'Text', value: 'Sow in rows.' },
            ],
          },
        },
        state: { kind: 'answered', choice: 'approve' },
      },
    ],
  });
});
