import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { ModelRequest } from '@heynixie/agent';
import type { ScriptedReply, ScriptedToolUse } from '@heynixie/agent/test-utils';
import { createFakeCodeRuntime, runFakeLines } from '@heynixie/code/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { InputOf } from '@heynixie/kernel/test-utils';
import type { RuleBody } from '@heynixie/rules';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import type { NixieOperations } from '../start/build-nixie-features.ts';

interface RulingRow {
  readonly operation: string;

  // Which of the operation's effects the action has. Left out, all of them.
  readonly effects?: readonly string[];
  readonly contacts?: readonly string[];
  readonly changesData: boolean;
  readonly undoable: boolean;
  readonly kind: 'allow' | 'ask';
  readonly text: string;
  readonly credits: readonly string[];
}

async function setupTest(replies: readonly ScriptedReply[] = []) {
  const fake = createFakeCodeRuntime(runFakeLines);

  const testHost = await startAssistantTestHost(replies, {
    codeRunner: { runtime: fake.runtime, image: 'code-test' },
  });

  const nixie = testHost.nixie;
  const cause = [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }];

  return {
    requests: testHost.scripted.requests,
    readRules: async () => {
      const listed = await nixie.you.act('rules.list', {});

      invariant(listed.kind === 'done', `the rules list ended ${listed.kind}`);

      const rules = listed.value;

      return {
        count: rules.length,
        readID: (name: string) => {
          const rule = rules.find((candidate) => candidate.body?.name === name);

          invariant(rule !== undefined, `no rule is named ${name}`);

          return rule.rule;
        },
      };
    },
    readRuleBodies: async () => {
      const listed = await nixie.you.act('rules.list', {});

      invariant(listed.kind === 'done', `the rules list ended ${listed.kind}`);

      return listed.value.map((rule) => rule.body);
    },
    retireRule: async (name: string) => {
      const listed = await nixie.you.act('rules.list', {});

      invariant(listed.kind === 'done', `the rules list ended ${listed.kind}`);

      const rule = listed.value.find((candidate) => candidate.body?.name === name);

      invariant(rule !== undefined, `no rule is named ${name}`);

      return nixie.you.act('rules.change', { kind: 'retire', rule: rule.rule, base: rule.version });
    },
    writeRule: (body: RuleBody) => nixie.you.act('rules.change', { kind: 'write', body }),

    // The fields of the card that waits.
    readCardFields: async () => {
      const asked = await nixie.you.act('kernel.questions', { state: 'open' });

      invariant(asked.kind === 'done', `the questions read ended ${asked.kind}`);

      const description = asked.value[0]?.description;

      invariant(description?.kind === 'drawn', 'a card waits');

      return description.value.fields;
    },
    approve: async (questionID: string) => {
      const open = await nixie.you.act('kernel.questions', { state: 'open' });

      invariant(open.kind === 'done', `the questions read ended ${open.kind}`);

      const question = open.value.find((one) => one.id === questionID);

      invariant(question?.description.kind === 'drawn', 'the question has a description');

      const answered = await nixie.you.act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
      });

      return answered.kind;
    },
    writeNote: (title: string) =>
      nixie.host
        .capability(nixie.actors.assistant, ['notebook.write'], { cause })
        .act('notebook.write', { title, body: 'Sow in rows.' }),
    writeSkill: (text: string, name = 'garden') =>
      nixie.host
        .capability(nixie.actors.assistant, ['skills.write'], { cause })
        .act('skills.write', {
          name,
          files: [{ path: 'SKILL.md', text }],
        }),
    ownerWriteSkill: (text: string) =>
      nixie.you.act('skills.write', { name: 'garden', files: [{ path: 'SKILL.md', text }] }),
    startMandate: (title: string) =>
      nixie.you.act('rules.propose-mandate', {
        title,
        rules: [{ ruling: 'allow', effects: ['notebook.write'], note: title }],
      }),
    post: (text: string) => nixie.you.act('conversation.post', { text }),
    remember: (text: string) =>
      nixie.host
        .capability(nixie.actors.assistant, ['memory.remember'], { cause })
        .act('memory.remember', {
          gist: 'a note',
          topic: 'Misc',
          sourceIDs: [{ type: 'threads.thread', id: 'conversation' }],
          text,
          subject: 'owner',
        }),
    actAsAssistant: (
      operation:
        | 'tasks.create'
        | 'notebook.retire'
        | 'notebook.link'
        | 'notebook.forget'
        | 'reminders.cancel'
        | 'reminders.skip'
        | 'reminders.snooze'
        | 'skills.retire'
        | 'memory.forget'
        | 'rules.change'
        | 'rules.list'
        | 'rules.list-standing'
        | 'rules.propose-mandate'
        | 'rules.end-mandate'
        | 'rules.grant',
      input: unknown,
    ) =>
      nixie.host
        .capability(nixie.actors.assistant, [operation], { cause })
        .actByName(operation, input),

    createTask: async (input: InputOf<NixieOperations['tasks.create']>) => {
      const created = await nixie.host
        .capability(nixie.actors.assistant, ['tasks.create'], { cause })
        .act('tasks.create', input);

      invariant(created.kind === 'done', `the task create ended ${created.kind}`);

      return created.value;
    },

    // Starts a task whose model makes the calls in its first turn, and hands back what each call
    // answered once the task's second turn has read them.
    runTaskCalls: async (toolUses: readonly ScriptedToolUse[]) => {
      const taskName = 'Tidy the garden notes';
      const isTaskRequest = (request: ModelRequest) => request.system.includes(taskName);

      testHost.scripted.push(
        { toolUses, when: isTaskRequest },
        { text: 'The notes are tidy.', when: isTaskRequest },
        { text: 'Noted.', when: (request) => !isTaskRequest(request) },
      );

      const created = await nixie.host
        .capability(nixie.actors.assistant, ['tasks.create'], { cause })
        .act('tasks.create', { name: taskName, brief: 'Tidy the notes on the garden.' });

      invariant(created.kind === 'done', `the task create ended ${created.kind}`);

      const readTaskRequests = () =>
        testHost.scripted.requests.filter((request) => isTaskRequest(request));

      await waitFor(() => {
        expect(readTaskRequests()).toHaveLength(2);
      });

      return readTaskRequests()[1]?.messages.filter((message) => message.role === 'result');
    },
    ownerForgetNote: (noteID: string, version: number) =>
      nixie.you.actByName('notebook.forget', { noteID, version }),
    listNotes: () => nixie.you.act('notebook.list', { include: 'all' }),
    setReminder: async (text: string) => {
      const set = await nixie.host
        .capability(nixie.actors.assistant, ['reminders.set'], { cause })
        .act('reminders.set', {
          threadID: 'conversation',
          name: 'Garden',
          note: text,
          when: { at: Date.now() + 3_600_000 },
        });

      invariant(set.kind === 'done', 'the reminder is set');

      return set.value.reminderID;
    },
    readNewestActivity: () => nixie.you.act('kernel.activity', { newestFirst: true }),

    // How the rules in force decide one action of the assistant's in the conversation.
    testRuling: (
      row: Pick<RulingRow, 'operation' | 'effects' | 'contacts' | 'changesData' | 'undoable'> & {
        readonly destinations?: { kind: string; id: string }[];
        readonly price?: number | null;
      },
    ) =>
      nixie.you.act('rules.test', {
        draft: { body: { name: 'nothing', ruling: 'deny', effects: ['nothing.matches'] } },
        action: {
          operation: row.operation,
          actorID: nixie.actors.assistant.id,
          input: {},
          cause,
          impact: {
            changesData: row.changesData,
            undoable: row.undoable,
            ...(row.effects === undefined ? {} : { effects: [...row.effects] }),
            widensAccess: false,
            destinations: row.destinations ?? [],
            contacts: [
              ...(row.contacts ?? (row.destinations ?? []).map((place) => `https://${place.id}`)),
            ],
            ...(row.price === undefined ? {} : { price: row.price }),
          },
        },
      }),
    runCode: (threadID: string, program: string) =>
      nixie.host
        .capability(nixie.actors.assistant, ['code.run'], {
          cause: [{ type: 'threads.thread', id: threadID }],
        })
        .act('code.run', { language: 'bash', program }),
    readQuestions: (state: 'open' | 'answered') => nixie.you.act('kernel.questions', { state }),
    stop: () => nixie.stop({ graceMs: 0 }),

    // The name of each data file, and the files that hold each text.
    readDataFileHolders: (
      texts: Readonly<Record<string, string>>,
    ): Readonly<Record<string, readonly string[]>> => {
      // A start that adds a migration, as the sandboxes service's first start does, first copies the
      // store into a folder, which holds nothing from after the start.
      const files = readdirSync(testHost.folder, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => ({
          name: entry.name,
          text: readFileSync(join(testHost.folder, entry.name)).toString('latin1'),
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
  'it answers $result to the assistant writing a skill from the conversation under your $ruling rule for $cause, once the starter rule that allows skills is retired',
  async (row) => {
    const ctx = await setupTest();
    const retired = await ctx.retireRule('allow-skills');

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
      toolUses: [
        {
          name: 'skills_write',
          input: {
            name: 'pruning',
            files: [
              {
                path: 'SKILL.md',
                text: '---\nname: pruning\ndescription: Times the pruning.\n---\nPrune before spring.\n',
              },
            ],
          },
        },
        { name: 'skills_read', input: { name: 'garden' } },
      ],
      stop: 'tool_uses',
    },
    { text: 'I asked you about the new skill.' },
  ]);

  const written = await ctx.ownerWriteSkill(
    '---\nname: garden\ndescription: Times the watering.\n---\nWater after six.\n',
  );

  invariant(written.kind === 'done', `the owner's skill write ended ${written.kind}`);

  await ctx.writeRule({ name: 'ask skills', ruling: 'ask', effects: ['skills.write'] });
  await ctx.post('Write a skill for the pruning.');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  expect(ctx.requests[1]?.messages.slice(-2)).toStrictEqual([
    expect.objectContaining({
      name: 'skills_write',
      text: expect.stringMatching(/^Waiting for your human's approval as `qst_\w+`\./u),
    }),
    expect.objectContaining({
      name: 'skills_read',
      text: expect.stringContaining('Water after six.'),
    }),
  ]);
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
    '---\nname: pruning\ndescription: Times the pruning.\n---\nPrune before spring.\n',
    'pruning',
  );

  expect({ approved, next }).toMatchObject({
    approved: { kind: 'done', value: { kind: 'answered', result: { kind: 'done' } } },
    next: { kind: 'denied' },
  });
});

test.each(['conversation', 'tasks/gardenrun1'])(
  'it runs the code the assistant runs in the %s thread under the starter rule allow-undoable-changes',
  async (threadID) => {
    const ctx = await setupTest();
    const ran = await ctx.runCode(threadID, 'echo sprouted');

    expect(ran).toMatchObject({
      kind: 'done',
      value: { kind: 'ran', stdout: { text: 'sprouted\n' } },
    });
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

test('it lets the assistant list its mandates and standing rules in a new nixie without asking, and asks before a mandate', async () => {
  const ctx = await setupTest();
  const listed = await ctx.actAsAssistant('rules.list-standing', {});

  const proposed = await ctx.actAsAssistant('rules.propose-mandate', {
    title: 'Notes today',
    rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
  });

  expect({ listed: listed.kind, proposed }).toStrictEqual({
    listed: 'done',
    proposed: {
      kind: 'asked',
      actionID: expect.any(String),
      questionID: expect.any(String),
      shortID: expect.stringMatching(/^qst_/u),
      reason: {
        text: 'it widens access, so it always asks',
        credits: [],
        detail: { answerTakes: 'none' },
      },
    },
  });
});

test('it lets the assistant end a mandate longer than a day without asking', async () => {
  const ctx = await setupTest();

  const proposed = await ctx.actAsAssistant('rules.propose-mandate', {
    title: 'Notes while the move lasts',
    rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
    until: Date.now() + 14 * 24 * 60 * 60 * 1000,
  });

  invariant(proposed.kind === 'asked', `the mandate proposal ended ${proposed.kind}`);

  const approved = await ctx.approve(proposed.questionID);
  const listed = await ctx.actAsAssistant('rules.list-standing', {});

  invariant(listed.kind === 'done', 'the assistant lists its mandates');

  const listedMandate = z.object({ mandate: z.string() });
  const standing = z.object({ mandates: z.array(listedMandate) });
  const [mandate] = standing.parse(listed.value).mandates;

  invariant(mandate !== undefined, 'a mandate is in force');

  const ended = await ctx.actAsAssistant('rules.end-mandate', { mandate: mandate.mandate });

  expect({ approved, ended: ended.kind }).toStrictEqual({ approved: 'done', ended: 'done' });
});

test('it finds and ends an active mandate behind 51 newer ones', async () => {
  const ctx = await setupTest();
  const first = await ctx.startMandate('Planting notes');

  invariant(first.kind === 'done', `the first mandate ended ${first.kind}`);

  for (let index = 1; index <= 51; index += 1) {
    const newer = await ctx.startMandate(`Watering notes ${index}`);

    invariant(newer.kind === 'done', `the newer mandate ended ${newer.kind}`);
  }

  const standing = await ctx.actAsAssistant('rules.list-standing', {});
  const all = await ctx.actAsAssistant('rules.list', {});

  invariant(standing.kind === 'done' && all.kind === 'done', 'the assistant can list its rules');

  const mandate = z.object({ mandate: z.string().nullable() });
  const rule = z.object({ mandateID: z.string().nullable() });
  const latest = z.object({ mandates: z.array(mandate) });
  const active = z.array(rule);
  const recent = latest.parse(standing.value).mandates;
  const original = active.parse(all.value).find((row) => row.mandateID === first.value.mandate);

  expect(recent).toHaveLength(50);
  expect(recent).not.toContainEqual({ mandate: first.value.mandate });

  invariant(typeof original?.mandateID === 'string', 'the full list includes the original mandate');

  const ended = await ctx.actAsAssistant('rules.end-mandate', { mandate: original.mandateID });

  expect(ended).toMatchObject({ kind: 'done', value: { retired: [expect.any(String)], kept: [] } });
});

test("it says on the card of a change to a starter rule that the rule's note is nixie's", async () => {
  const ctx = await setupTest();
  const rules = await ctx.readRules();

  await ctx.actAsAssistant('rules.change', {
    kind: 'retire',
    rule: rules.readID('deny-blocked'),
    base: 1,
  });

  const fields = await ctx.readCardFields();

  expect(fields.at(-1)).toStrictEqual({
    label: 'Rule note by nixie',
    value: 'nixie never reaches a place you blocked. Without this rule, a block does nothing.',
  });
});

test('it gives a task the rules it needs at once under your rule that names it, and opens no card', async () => {
  const ctx = await setupTest();

  const rule = await ctx.writeRule({
    name: 'grant away',
    ruling: 'allow',
    effects: ['rules.grant'],
  });

  invariant(rule.kind === 'done', `the rule write ended ${rule.kind}`);

  await ctx.createTask({
    name: 'Tidy the garden notes',
    brief: 'Forget the notes on old plantings.',
    ongoing: true,
    actions: ['notebook_forget'],
  });

  await waitFor(async () => {
    const bodies = await ctx.readRuleBodies();

    expect(bodies).toContainEqual(
      expect.objectContaining({
        ruling: 'allow',
        effects: ['notebook.forget', 'memory.recall', 'memory.list-unused'],
      }),
    );
  });

  const questions = await ctx.readQuestions('open');

  expect(questions).toMatchObject({ kind: 'done', value: [] });
});

test('it asks you once by itself for the rules that a task needs', async () => {
  const ctx = await setupTest();

  const created = await ctx.createTask({
    name: 'Tidy the garden notes',
    brief: 'Forget the notes on old plantings.',
    ongoing: true,
    actions: ['notebook_forget'],
  });

  const questions = await waitFor(async () => {
    const open = await ctx.readQuestions('open');

    invariant(open.kind === 'done' && open.value.length > 0, 'no card is open yet');

    return open.value;
  });

  expect({ rules: created.rules, questions }).toStrictEqual({
    rules: {
      changes: [expect.stringContaining('notebook.forget')],
      mayStillAsk: [],
      refused: [],
      refusedPlaces: [],
      elsewhere: expect.stringContaining('a place outside nixie'),
    },
    questions: [expect.objectContaining({ operation: 'rules.grant', actorID: 'system/rules' })],
  });
});

test('it gives a task no standing allow that would let it mark places known', async () => {
  const ctx = await setupTest();

  const created = await ctx.createTask({
    name: 'Tidy the garden notes',
    brief: 'Forget old notes, and mark the garden shops that the others name.',
    ongoing: true,
    actions: ['notebook_forget', 'places_mark'],
  });

  // the rule leaves out whatever lets nixie do more, so a mark still asks
  expect(created.rules).toMatchObject({
    changes: [expect.stringContaining("when it doesn't let nixie do more")],
  });
});

test('it lets the assistant create a task, write a skill and retire a note in a new nixie without asking', async () => {
  const ctx = await setupTest();
  const note = await ctx.writeNote('Garlic');

  invariant(note.kind === 'done', `the note write ended ${note.kind}`);

  const created = await ctx.actAsAssistant('tasks.create', {
    name: 'Compare kettles',
    brief: 'Compare three kettles.',
  });

  const skill = await ctx.writeSkill(
    '---\nname: garden\ndescription: Times the watering.\n---\nWater before nine.\n',
  );

  const retired = await ctx.actAsAssistant('notebook.retire', { noteID: note.value.noteID });
  const questions = await ctx.readQuestions('open');

  expect({ created, skill, retired, questions }).toStrictEqual({
    created: {
      kind: 'done',
      actionID: expect.any(String),
      value: {
        kind: 'created',
        taskID: expect.any(String),
        isRepeat: false,
        firstAtMs: null,
        rules: null,
        tools: expect.any(Array),
      },
      sources: expect.any(Array),
      changed: expect.any(String),
    },
    skill: {
      kind: 'done',
      actionID: expect.any(String),
      value: { kind: 'applied', name: 'garden', version: expect.any(String) },
      sources: [
        { type: 'agents.agent', id: expect.any(String) },
        { type: 'skills.skill', id: expect.any(String) },
      ],
      changed: expect.any(String),
    },
    retired: {
      kind: 'done',
      actionID: expect.any(String),
      value: { kind: 'retired' },
      sources: [{ type: 'notebook.note', id: expect.any(String) }],
      changed: expect.any(String),
    },
    questions: { kind: 'done', actionID: expect.any(String), value: [], sources: [] },
  });
});

// Each row gives an operation with the impact it declares.
test.each<RulingRow>([
  {
    operation: 'tasks.create',
    effects: ['tasks.create'],
    changesData: true,
    undoable: false,
    kind: 'allow',
    text: 'the rule allow-tasks allows tasks.create (Creating, steering and scheduling a task never asks. What the task does meets the rules itself.)',
    credits: ['allow-tasks'],
  },
  {
    operation: 'tasks.create',
    effects: ['tasks.create', 'tasks.give-own-note'],
    changesData: true,
    undoable: false,
    kind: 'ask',
    text: 'tasks.give-own-note always asks',
    credits: [],
  },
  {
    operation: 'tasks.change',
    effects: ['tasks.change'],
    changesData: true,
    undoable: false,
    kind: 'allow',
    text: 'the rule allow-tasks allows tasks.change (Creating, steering and scheduling a task never asks. What the task does meets the rules itself.)',
    credits: ['allow-tasks'],
  },
  {
    operation: 'tasks.change',
    effects: ['tasks.change', 'tasks.give-own-note'],
    changesData: true,
    undoable: false,
    kind: 'ask',
    text: 'tasks.give-own-note always asks',
    credits: [],
  },
  {
    operation: 'tasks.message',
    changesData: true,
    undoable: false,
    kind: 'allow',
    text: 'the rule allow-tasks allows tasks.message (Creating, steering and scheduling a task never asks. What the task does meets the rules itself.)',
    credits: ['allow-tasks'],
  },
  {
    operation: 'tasks.send',
    changesData: true,
    undoable: false,
    kind: 'allow',
    text: 'the rule allow-tasks allows tasks.send (Creating, steering and scheduling a task never asks. What the task does meets the rules itself.)',
    credits: ['allow-tasks'],
  },
  {
    operation: 'tasks.stop',
    changesData: true,
    undoable: false,
    kind: 'allow',
    text: 'the rule allow-tasks allows tasks.stop (Creating, steering and scheduling a task never asks. What the task does meets the rules itself.)',
    credits: ['allow-tasks'],
  },
  {
    operation: 'tasks.end',
    changesData: true,
    undoable: false,
    kind: 'allow',
    text: 'the rule allow-tasks allows tasks.end (Creating, steering and scheduling a task never asks. What the task does meets the rules itself.)',
    credits: ['allow-tasks'],
  },
  {
    operation: 'time.skip',
    changesData: true,
    undoable: false,
    kind: 'allow',
    text: 'the rule allow-tasks allows time.skip (Creating, steering and scheduling a task never asks. What the task does meets the rules itself.)',
    credits: ['allow-tasks'],
  },
  {
    operation: 'time.postpone',
    changesData: true,
    undoable: false,
    kind: 'allow',
    text: 'the rule allow-tasks allows time.postpone (Creating, steering and scheduling a task never asks. What the task does meets the rules itself.)',
    credits: ['allow-tasks'],
  },
  {
    operation: 'skills.write',
    changesData: true,
    undoable: false,
    kind: 'allow',
    text: 'the rule allow-skills allows skills.write (Keeping skills never asks, and every version stays.)',
    credits: ['allow-skills'],
  },
  {
    operation: 'skills.edit',
    changesData: true,
    undoable: false,
    kind: 'allow',
    text: 'the rule allow-skills allows skills.edit (Keeping skills never asks, and every version stays.)',
    credits: ['allow-skills'],
  },
  {
    operation: 'skills.retire',
    changesData: true,
    undoable: false,
    kind: 'allow',
    text: 'the rule allow-skills allows skills.retire (Keeping skills never asks, and every version stays.)',
    credits: ['allow-skills'],
  },
  {
    operation: 'notebook.link',
    changesData: true,
    undoable: true,
    kind: 'allow',
    text: 'the rule allow-undoable-changes allows notebook.link (A change that stays inside nixie and can be undone never asks.)',
    credits: ['allow-undoable-changes'],
  },
  {
    operation: 'notebook.retire',
    changesData: true,
    undoable: true,
    kind: 'allow',
    text: 'the rule allow-undoable-changes allows notebook.retire (A change that stays inside nixie and can be undone never asks.)',
    credits: ['allow-undoable-changes'],
  },
  {
    operation: 'notebook.write',
    changesData: true,
    undoable: true,
    kind: 'allow',
    text: 'the rule allow-undoable-changes allows notebook.write (A change that stays inside nixie and can be undone never asks.)',
    credits: ['allow-undoable-changes'],
  },
  {
    operation: 'notebook.edit',
    changesData: true,
    undoable: true,
    kind: 'allow',
    text: 'the rule allow-undoable-changes allows notebook.edit (A change that stays inside nixie and can be undone never asks.)',
    credits: ['allow-undoable-changes'],
  },
  {
    operation: 'memory.remember',
    changesData: true,
    undoable: true,
    kind: 'allow',
    text: 'the rule allow-undoable-changes allows memory.remember (A change that stays inside nixie and can be undone never asks.)',
    credits: ['allow-undoable-changes'],
  },
  {
    operation: 'memory.edit',
    changesData: true,
    undoable: true,
    kind: 'allow',
    text: 'the rule allow-undoable-changes allows memory.edit (A change that stays inside nixie and can be undone never asks.)',
    credits: ['allow-undoable-changes'],
  },
  {
    operation: 'reminders.set',
    changesData: true,
    undoable: true,
    kind: 'allow',
    text: 'the rule allow-undoable-changes allows reminders.set (A change that stays inside nixie and can be undone never asks.)',
    credits: ['allow-undoable-changes'],
  },
  {
    operation: 'reminders.edit',
    changesData: true,
    undoable: true,
    kind: 'allow',
    text: 'the rule allow-undoable-changes allows reminders.edit (A change that stays inside nixie and can be undone never asks.)',
    credits: ['allow-undoable-changes'],
  },
  {
    operation: 'reminders.cancel',
    changesData: true,
    undoable: false,
    kind: 'allow',
    text: "the rule allow-reminder-cancel allows reminders.cancel (Cancelling, skipping or snoozing a reminder never asks, though it can't be undone.)",
    credits: ['allow-reminder-cancel'],
  },
  {
    operation: 'reminders.skip',
    changesData: true,
    undoable: false,
    kind: 'allow',
    text: "the rule allow-reminder-cancel allows reminders.skip (Cancelling, skipping or snoozing a reminder never asks, though it can't be undone.)",
    credits: ['allow-reminder-cancel'],
  },
  {
    operation: 'reminders.snooze',
    changesData: true,
    undoable: false,
    kind: 'allow',
    text: "the rule allow-reminder-cancel allows reminders.snooze (Cancelling, skipping or snoozing a reminder never asks, though it can't be undone.)",
    credits: ['allow-reminder-cancel'],
  },
  {
    operation: 'memory.forget',
    changesData: true,
    undoable: false,
    kind: 'ask',
    text: 'no rule allows memory.forget',
    credits: [],
  },
  {
    operation: 'reminders.forget',
    changesData: true,
    undoable: false,
    kind: 'ask',
    text: 'no rule allows reminders.forget',
    credits: [],
  },
  {
    operation: 'google.mail-label',
    changesData: true,
    undoable: false,
    kind: 'allow',
    text: 'the rule allow-google-changes allows google.mail-label (A change inside your own Google account that reaches nobody else never asks.)',
    credits: ['allow-google-changes'],
  },
  {
    operation: 'google.mail-draft',
    changesData: true,
    undoable: false,
    kind: 'allow',
    text: 'the rule allow-google-changes allows google.mail-draft (A change inside your own Google account that reaches nobody else never asks.)',
    credits: ['allow-google-changes'],
  },
  {
    operation: 'google.calendar-create-event',
    effects: ['google.calendar-create-event'],
    changesData: true,
    undoable: false,
    kind: 'allow',
    text: 'the rule allow-google-changes allows google.calendar-create-event (A change inside your own Google account that reaches nobody else never asks.)',
    credits: ['allow-google-changes'],
  },
  {
    operation: 'google.calendar-change-event',
    effects: ['google.calendar-change-event'],
    changesData: true,
    undoable: false,
    kind: 'allow',
    text: 'the rule allow-google-changes allows google.calendar-change-event (A change inside your own Google account that reaches nobody else never asks.)',
    credits: ['allow-google-changes'],
  },
  {
    operation: 'google.calendar-cancel-event',
    effects: ['google.calendar-cancel-event'],
    changesData: true,
    undoable: false,
    kind: 'allow',
    text: 'the rule allow-google-changes allows google.calendar-cancel-event (A change inside your own Google account that reaches nobody else never asks.)',
    credits: ['allow-google-changes'],
  },
  {
    operation: 'google.drive-create',
    changesData: true,
    undoable: false,
    kind: 'allow',
    text: 'the rule allow-google-changes allows google.drive-create (A change inside your own Google account that reaches nobody else never asks.)',
    credits: ['allow-google-changes'],
  },
  {
    operation: 'google.drive-change',
    effects: ['google.drive-change'],
    contacts: ['https://www.googleapis.com'],
    changesData: true,
    undoable: true,
    kind: 'allow',
    text: 'the rule allow-google-changes allows google.drive-change (A change inside your own Google account that reaches nobody else never asks.)',
    credits: ['allow-google-changes'],
  },
  {
    operation: 'google.drive-change',
    effects: ['google.drive-change-shared'],
    contacts: ['https://www.googleapis.com'],
    changesData: true,
    undoable: true,
    kind: 'ask',
    text: 'no rule allows google.drive-change',
    credits: [],
  },
  {
    operation: 'google.drive-edit-doc',
    effects: ['google.drive-edit-doc'],
    contacts: ['https://www.googleapis.com', 'https://docs.googleapis.com'],
    changesData: true,
    undoable: true,
    kind: 'allow',
    text: 'the rule allow-everyday-actions allows google.drive-edit-doc (An everyday action on your own things never asks.)',
    credits: ['allow-everyday-actions'],
  },
  {
    operation: 'google.drive-edit-sheet',
    effects: ['google.drive-edit-sheet'],
    contacts: ['https://www.googleapis.com', 'https://sheets.googleapis.com'],
    changesData: true,
    undoable: true,
    kind: 'allow',
    text: 'the rule allow-everyday-actions allows google.drive-edit-sheet (An everyday action on your own things never asks.)',
    credits: ['allow-everyday-actions'],
  },
  {
    operation: 'google.calendar-create-event',
    effects: ['google.calendar-invite'],
    changesData: true,
    undoable: false,
    kind: 'ask',
    text: 'no rule allows google.calendar-create-event',
    credits: [],
  },
  {
    operation: 'google.mail-send',
    changesData: true,
    undoable: false,
    kind: 'ask',
    text: 'no rule allows google.mail-send',
    credits: [],
  },
  {
    operation: 'google.drive-trash',
    changesData: true,
    undoable: false,
    kind: 'ask',
    text: 'no rule allows google.drive-trash',
    credits: [],
  },
])('it rules $operation $kind under the starter rules', async (row) => {
  const ctx = await setupTest();
  const rules = await ctx.readRules();
  const tested = await ctx.testRuling(row);

  const ruling = {
    kind: row.kind,
    text: row.text,
    credits: row.credits.map((name) => ({ rule: rules.readID(name), version: 1, isDraft: false })),
  };

  expect(tested).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      current: ruling,
      draft: { ...ruling, words: { words: '**Deny** `nothing.matches`.' } },
      issues: [
        'it names nothing.matches, which no installed feature has, so that name matches no action until a feature that has it is installed',
      ],
    },
    sources: Array.from({ length: rules.count }, () => ({
      type: 'rules.rule',
      id: expect.any(String),
    })),
  });
});

// Both rules match a read, and the ruling lists them in no fixed order.
test.each(['notebook.read', 'memory.recall'])(
  'it rules %s allow under both allow-reads and allow-undoable-changes',
  async (operation) => {
    const ctx = await setupTest();
    const rules = await ctx.readRules();
    const tested = await ctx.testRuling({ operation, changesData: false, undoable: true });

    const reads = `the rule allow-reads allows ${operation} (Reading never asks, inside nixie or outside it.)`;
    const undoable = `the rule allow-undoable-changes allows ${operation} (A change that stays inside nixie and can be undone never asks.)`;

    const ruling = {
      kind: 'allow' as const,
      text: expect.toBeOneOf([`${reads}; ${undoable}`, `${undoable}; ${reads}`]),
      credits: expect.toIncludeSameMembers([
        { rule: rules.readID('allow-reads'), version: 1, isDraft: false },
        { rule: rules.readID('allow-undoable-changes'), version: 1, isDraft: false },
      ]),
    };

    expect(tested).toStrictEqual({
      kind: 'done',
      actionID: expect.any(String),
      value: {
        current: ruling,
        draft: { ...ruling, words: { words: '**Deny** `nothing.matches`.' } },
        issues: [
          'it names nothing.matches, which no installed feature has, so that name matches no action until a feature that has it is installed',
        ],
      },
      sources: Array.from({ length: rules.count }, () => ({
        type: 'rules.rule',
        id: expect.any(String),
      })),
    });
  },
);

test('it retires a skill of the assistant without asking, though that cannot be undone', async () => {
  const ctx = await setupTest();

  const skill = await ctx.writeSkill(
    '---\nname: garden\ndescription: Times the watering.\n---\nWater before nine.\n',
  );

  invariant(skill.kind === 'done', `the skill write ended ${skill.kind}`);

  const retired = await ctx.actAsAssistant('skills.retire', { name: 'garden' });

  expect(retired).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { name: 'garden', retired: true },
    sources: [
      { type: 'agents.agent', id: expect.any(String) },
      { type: 'skills.skill', id: expect.any(String) },
    ],
    changed: 'garden',
  });
});

test('it asks before the assistant forgets a note in the conversation, with the title on the card', async () => {
  const ctx = await setupTest();
  const note = await ctx.writeNote('Garlic');

  invariant(note.kind === 'done', `the note write ended ${note.kind}`);

  const forgotten = await ctx.actAsAssistant('notebook.forget', {
    noteID: note.value.noteID,
    version: note.value.version,
  });

  const questions = await ctx.readQuestions('open');

  expect({ forgotten, questions }).toMatchObject({
    forgotten: { kind: 'asked', reason: { text: 'no rule allows notebook.forget' } },
    questions: {
      kind: 'done',
      value: [
        {
          operation: 'notebook.forget',
          description: {
            kind: 'drawn',
            value: {
              sentence: 'Forget a note, for good',
              fields: [
                { label: 'Note', value: 'Garlic' },
                { label: 'Version', value: '1' },
                { label: 'Versions that go', value: '1' },
                { label: 'Links that go', value: '0' },
                { label: 'Links to it that stay', value: '0' },
              ],
              approveLabel: 'Forget note',
            },
          },
        },
      ],
    },
  });
});

test('it asks before a task it runs forgets a note, with the title on the card', async () => {
  const ctx = await setupTest();
  const note = await ctx.writeNote('Garlic');

  invariant(note.kind === 'done', `the note write ended ${note.kind}`);

  const results = await ctx.runTaskCalls([
    {
      name: 'notebook_forget',
      input: { noteID: note.value.noteID, version: note.value.version },
    },
  ]);

  const questions = await ctx.readQuestions('open');

  expect({ results, questions }).toMatchObject({
    results: [
      {
        name: 'notebook_forget',
        isError: false,
        text: expect.stringMatching(/^Waiting for your human's approval as `qst_\w+`\./u),
      },
    ],
    questions: {
      kind: 'done',
      value: [
        {
          operation: 'notebook.forget',
          description: {
            kind: 'drawn',
            value: {
              sentence: 'Forget a note, for good',
              fields: [
                { label: 'Note', value: 'Garlic' },
                { label: 'Version', value: '1' },
                { label: 'Versions that go', value: '1' },
                { label: 'Links that go', value: '0' },
                { label: 'Links to it that stay', value: '0' },
              ],
              approveLabel: 'Forget note',
            },
          },
        },
      ],
    },
  });
});

test('it erases the note once you approve the forget', async () => {
  const ctx = await setupTest();
  const note = await ctx.writeNote('Garlic');

  await ctx.writeNote('Shed');

  invariant(note.kind === 'done', `the note write ended ${note.kind}`);

  await ctx.actAsAssistant('notebook.forget', {
    noteID: note.value.noteID,
    version: note.value.version,
  });

  const answered = await ctx.approveOpenQuestion();
  const notes = await ctx.listNotes();

  expect({ answered, notes }).toMatchObject({
    answered: {
      kind: 'done',
      value: { kind: 'answered', result: { kind: 'done', value: { kind: 'forgotten' } } },
    },
    notes: { kind: 'done', value: { notes: [{ title: 'Shed' }] } },
  });
});

test('it erases a note you forget yourself without asking', async () => {
  const ctx = await setupTest();
  const note = await ctx.writeNote('Garlic');

  invariant(note.kind === 'done', `the note write ended ${note.kind}`);

  const forgotten = await ctx.ownerForgetNote(note.value.noteID, note.value.version);

  expect(forgotten).toMatchObject({ kind: 'done', value: { kind: 'forgotten' } });
});

test('it links and retires a note of the assistant in the conversation without asking', async () => {
  const ctx = await setupTest();
  const garlic = await ctx.writeNote('Garlic');
  const shed = await ctx.writeNote('Shed');

  invariant(garlic.kind === 'done' && shed.kind === 'done', 'both notes are written');

  const linked = await ctx.actAsAssistant('notebook.link', {
    fromNoteID: garlic.value.noteID,
    to: { type: 'notebook.note', id: shed.value.noteID },
    type: 'part-of',
  });

  const retired = await ctx.actAsAssistant('notebook.retire', { noteID: garlic.value.noteID });

  expect({ linked, retired }).toMatchObject({
    linked: { kind: 'done', value: { kind: 'linked' } },
    retired: { kind: 'done', value: { kind: 'retired' } },
  });
});

test('it links and retires a note in a task it runs without asking', async () => {
  const ctx = await setupTest();
  const garlic = await ctx.writeNote('Garlic');
  const shed = await ctx.writeNote('Shed');

  invariant(garlic.kind === 'done' && shed.kind === 'done', 'both notes are written');

  const results = await ctx.runTaskCalls([
    {
      name: 'notebook_link',
      input: {
        fromNoteID: garlic.value.noteID,
        to: shed.value.shortID,
        type: 'part-of',
      },
    },
    { name: 'notebook_retire', input: { noteID: garlic.value.noteID } },
  ]);

  expect(results).toMatchObject([
    {
      name: 'notebook_link',
      isError: false,
      text: expect.stringContaining('"kind":"linked"'),
    },
    {
      name: 'notebook_retire',
      isError: false,
      text: expect.stringContaining('"kind":"retired"'),
    },
  ]);
});

test('it cancels a reminder of the assistant in the conversation without asking, and its record says that a cancel cannot be undone', async () => {
  const ctx = await setupTest();
  const reminderID = await ctx.setReminder('Water the beans');
  const cancelled = await ctx.actAsAssistant('reminders.cancel', { reminderID });
  const activity = await ctx.readNewestActivity();

  invariant(activity.kind === 'done', `the activity read ended ${activity.kind}`);

  const record = activity.value.records.find((entry) => entry.operation === 'reminders.cancel');

  expect({
    cancelled,
    reasons: record?.rulings.map((entry) => entry.ruling.reason.text),
  }).toMatchObject({
    cancelled: { kind: 'done', value: { reminderID: expect.any(String) } },
    reasons: [
      "the rule allow-reminder-cancel allows reminders.cancel (Cancelling, skipping or snoozing a reminder never asks, though it can't be undone.)",
      "the rule allow-reminder-cancel allows reminders.cancel (Cancelling, skipping or snoozing a reminder never asks, though it can't be undone.)",
    ],
  });
});

test('it cancels a reminder in a task it runs without asking, and its record says that a cancel cannot be undone', async () => {
  const ctx = await setupTest();
  const reminderID = await ctx.setReminder('Water the beans');
  const results = await ctx.runTaskCalls([{ name: 'reminders_cancel', input: { reminderID } }]);
  const activity = await ctx.readNewestActivity();

  invariant(activity.kind === 'done', `the activity read ended ${activity.kind}`);

  const record = activity.value.records.find((entry) => entry.operation === 'reminders.cancel');

  expect({
    results,
    reasons: record?.rulings.map((entry) => entry.ruling.reason.text),
  }).toMatchObject({
    results: [
      {
        name: 'reminders_cancel',
        isError: false,
        text: expect.stringContaining('"reminderID":"rem_'),
      },
    ],
    reasons: [
      "the rule allow-reminder-cancel allows reminders.cancel (Cancelling, skipping or snoozing a reminder never asks, though it can't be undone.)",
      "the rule allow-reminder-cancel allows reminders.cancel (Cancelling, skipping or snoozing a reminder never asks, though it can't be undone.)",
    ],
  });
});

test.each([
  { ruling: 'ask', result: 'asked' },
  { ruling: 'deny', result: 'denied' },
] as const)(
  "it answers $result to the assistant's cancel of a reminder under your $ruling rule for it",
  async (row) => {
    const ctx = await setupTest();
    const reminderID = await ctx.setReminder('Water the beans');

    await ctx.writeRule({ name: 'cancels', ruling: row.ruling, effects: ['reminders.cancel'] });

    const cancelled = await ctx.actAsAssistant('reminders.cancel', { reminderID });

    expect(cancelled).toMatchObject({ kind: row.result });
  },
);

test('it asks before the assistant forgets a memory, because no starter rule allows it', async () => {
  const ctx = await setupTest();
  const remembered = await ctx.remember('The hedge is trimmed in spring.');

  invariant(remembered.kind === 'done', `the memory write ended ${remembered.kind}`);

  const forgotten = await ctx.actAsAssistant('memory.forget', {
    items: [
      { itemID: remembered.value.itemID, version: remembered.value.version, state: 'active' },
    ],
  });

  expect(forgotten).toStrictEqual({
    kind: 'asked',
    actionID: expect.any(String),
    questionID: expect.any(String),
    shortID: expect.any(String),
    reason: {
      text: 'no rule allows memory.forget',
      credits: [],
      detail: { answerTakes: 'none', held: { by: 'no-rule', effects: ['memory.forget'] } },
    },
  });
});

test('it lets the assistant read a site outside nixie with no question, and asks about a change there', async () => {
  const ctx = await setupTest();

  const site = { destinations: [{ kind: 'host', id: 'garden.example' }] };

  const testAt = async (changesData: boolean) => {
    const tested = await ctx.testRuling({
      operation: 'web.open',
      changesData,
      undoable: true,
      ...site,
    });

    return tested.kind === 'done' ? tested.value.current.kind : tested.kind;
  };

  expect([await testAt(false), await testAt(true)]).toStrictEqual(['allow', 'ask']);
});

test('it lets the assistant run commands on its computer with no question, and asks before it acts on a site nobody named', async () => {
  const ctx = await setupTest();

  const testAct = async (effect: string, hosts: readonly string[]) => {
    const tested = await ctx.testRuling({
      operation: effect,
      changesData: true,
      undoable: false,
      effects: [effect],
      destinations: hosts.map((id) => ({ kind: 'host', id })),
    });

    return tested.kind === 'done' ? tested.value.current.kind : tested.kind;
  };

  expect({
    command: await testAct('computer.run', []),
    click: await testAct('computer.send', ['shop.example']),
  }).toStrictEqual({ command: 'allow', click: 'ask' });
});

test.each([
  { title: 'signs in', effects: ['vault.sign-in'], kind: 'allow' },
  {
    title: 'changes the password of an account that it made',
    effects: ['vault.change-password'],
    kind: 'allow',
  },
  {
    title: 'changes the password of an account of yours',
    effects: ['vault.change-password', 'vault.change-yours'],
    kind: 'ask',
  },
  { title: 'signs up on a site nobody named', effects: ['vault.sign-up'], kind: 'ask' },
  {
    title: 'opens a locked password',
    effects: ['vault.sign-in', 'vault.open-locked'],
    kind: 'ask',
  },
])('it answers $kind when the assistant $title', async (row) => {
  const ctx = await setupTest();

  const tested = await ctx.testRuling({
    operation: row.effects[0] ?? '',
    changesData: true,
    undoable: false,
    effects: [...row.effects],
    destinations: [{ kind: 'host', id: 'shop.example' }],
  });

  expect(tested).toMatchObject({ kind: 'done', value: { current: { kind: row.kind } } });
});

test.each([
  { title: 'at a price that nixie knows', effects: ['wallet.pay'], price: 900, kind: 'allow' },
  {
    title: 'with no exchange rate',
    effects: ['wallet.pay', 'wallet.unclear-total'],
    price: null,
    kind: 'ask',
  },
  {
    title: 'that may be the second for one purchase',
    effects: ['wallet.pay', 'wallet.repeat-unconfirmed'],
    price: 9,
    kind: 'ask',
  },
  {
    title: 'whose total nobody can read',
    effects: ['wallet.pay', 'wallet.unclear-total'],
    price: 9,
    kind: 'ask',
  },
  {
    title: 'with a locked card',
    effects: ['wallet.pay', 'wallet.open-locked'],
    price: 9,
    kind: 'ask',
  },
])('it answers $kind to a payment $title', async (row) => {
  const ctx = await setupTest();

  const tested = await ctx.testRuling({
    operation: 'wallet.pay',
    changesData: true,
    undoable: false,
    effects: [...row.effects],
    destinations: [{ kind: 'host', id: 'shop.example' }],
    price: row.price,
  });

  expect(tested).toMatchObject({ kind: 'done', value: { current: { kind: row.kind } } });
});

test('it lets the assistant mark a purchase that repeats as cancelled with no question', async () => {
  const ctx = await setupTest();

  const tested = await ctx.testRuling({
    operation: 'wallet.cancel',
    changesData: true,
    undoable: false,
  });

  expect(tested).toMatchObject({ kind: 'done', value: { current: { kind: 'allow' } } });
});

test('it lets the assistant keep a copy of a page that it looks at with no question', async () => {
  const ctx = await setupTest();

  const tested = await ctx.testRuling({
    operation: 'vault.inspect',
    changesData: true,
    undoable: true,
  });

  expect(tested).toMatchObject({ kind: 'done', value: { current: { kind: 'allow' } } });
});

test('it asks before the assistant adds a site to an account, also under your rule that allows all of the vault', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({ name: 'accounts', ruling: 'allow', effects: ['vault.*'] });

  const tested = await ctx.testRuling({
    operation: 'vault.add-site',
    changesData: true,
    undoable: false,
  });

  expect(tested).toMatchObject({ kind: 'done', value: { current: { kind: 'ask' } } });
});

test('it lets the assistant send a challenge to the solver with no question, and only to its own site', async () => {
  const ctx = await setupTest();

  const testSend = async (host: string) => {
    const tested = await ctx.testRuling({
      operation: 'computer.send',
      changesData: true,
      undoable: false,
      effects: ['computer.send'],
      destinations: [{ kind: 'host', id: host }],
    });

    return tested.kind === 'done' ? tested.value.current.kind : tested.kind;
  };

  expect({
    solver: await testSend('api.capsolver.com'),
    other: await testSend('other.capsolver.com'),
  }).toStrictEqual({ solver: 'allow', other: 'ask' });
});
