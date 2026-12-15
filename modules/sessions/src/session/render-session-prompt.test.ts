import { expect, test } from 'bun:test';
import { renderPrompt } from '@heynixie/prompts';
import { renderSessionPrompt } from './render-session-prompt';

function setupTest() {
  return {
    emptyMessaging: { directory: [], unlisted: [], ownerName: 'the owner', agentName: null },
    messagingOfThree: {
      unlisted: [],
      directory: [
        {
          taskID: 'conversation',
          name: 'Conversation',
          brief: 'Talks with the owner.',
          wakeable: true,
          speaker: 'conversation' as const,
        },
        {
          taskID: 'k3vq8m2xpa',
          name: 'Tide tables',
          brief: 'Find the high tides.',
          wakeable: true,
          speaker: 'plain_task' as const,
        },
        {
          taskID: 'w2n8d5hc4r',
          name: 'Moon phases',
          brief: 'List the phases.',
          wakeable: true,
          speaker: 'plain_task' as const,
        },
      ],
      ownerName: 'Robin',
      agentName: 'Aria',
    },
  };
}

test('it renders the session prompt with the persona and the skill catalog for the conversation', () => {
  const ctx = setupTest();

  const prompt = renderSessionPrompt(
    { kind: 'conversation' },
    {
      taskID: 'conversation',
      persona: 'You are nixie.',
      skillCatalog: 'Skills: tide-tables.',
      ownerName: 'Robin',
      messaging: ctx.messagingOfThree,
      prompts: {},
      report: null,
    },
  );

  expect(prompt).toBe(
    renderPrompt(
      'session',
      { persona: 'You are nixie.', skillCatalog: 'Skills: tide-tables.', owner: { name: 'Robin' } },
      {},
    ),
  );
});

test('it puts conversation guidance after the persona only in the conversation', () => {
  const ctx = setupTest();
  const guidance = 'Offer {{ owner.name }} two choices.';

  const values = {
    taskID: 'conversation',
    persona: 'You are a guide.',
    skillCatalog: 'Skills: trekking.',
    ownerName: 'Finch',
    messaging: ctx.emptyMessaging,
    prompts: { session: { parts: { conversation: guidance }, template: null } },
    report: null,
  };

  const conversation = renderSessionPrompt({ kind: 'conversation' }, values);

  const task = renderSessionPrompt(
    { kind: 'task', startedBy: 'conversation', report: 'wake' },
    values,
  );

  const call = renderSessionPrompt({ kind: 'call', callID: 'c2', prompt: 'On a call.' }, values);

  expect(conversation).toStartWith(
    'You are a guide.\n\nOffer Finch two choices.\n\nSkills: trekking.',
  );

  expect(task).not.toContain('Offer Finch two choices.');
  expect(call).not.toContain('Offer Finch two choices.');
  expect(task).toInclude('You are a guide.');
  expect(call).toInclude('You are a guide.');
});

test('it describes the clock at the end of the conversation prompt when enabled', () => {
  const ctx = setupTest();

  const prompt = renderSessionPrompt(
    { kind: 'conversation' },
    {
      taskID: 'conversation',
      persona: '',
      skillCatalog: null,
      ownerName: 'Robin',
      messaging: ctx.emptyMessaging,
      prompts: {},
      report: null,
      conversationClockEnabled: true,
    },
  );

  const session = renderPrompt(
    'session',
    { persona: '', skillCatalog: null, owner: { name: 'Robin' } },
    {},
  );

  expect(prompt).toBe(`${session}\n\nThe clock occasionally wakes you when nothing else has.`);
});

test('it leaves the line that starts a task out of the prompt of a call', () => {
  const ctx = setupTest();

  const prompt = renderSessionPrompt(
    { kind: 'call', callID: 'c1', prompt: 'You are on a call.' },
    {
      conversationClockEnabled: true,
      taskID: 'conversation',
      persona: 'You are nixie.',
      skillCatalog: null,
      ownerName: 'Robin',
      messaging: ctx.emptyMessaging,
      prompts: {},
      report: null,
    },
  );

  expect(prompt).toContain('Where you put things:');
  expect(prompt).not.toContain('Start a task');
  expect(prompt).toEndWith('\n\nYou are on a call.');
});

test("it renders the task prompt with the task's name and brief from the directory", () => {
  const ctx = setupTest();

  const prompt = renderSessionPrompt(
    { kind: 'task', startedBy: 'conversation', report: 'wake' },
    {
      conversationClockEnabled: true,
      taskID: 'k3vq8m2xpa',
      persona: '',
      skillCatalog: null,
      ownerName: 'Robin',
      messaging: {
        ...ctx.emptyMessaging,
        directory: [
          {
            taskID: 'k3vq8m2xpa',
            name: 'Tide tables',
            brief: 'Find the high tides for Saturday.',
            wakeable: true,
            speaker: 'plain_task',
          },
        ],
      },
      prompts: {},
      report: null,
    },
  );

  expect(prompt).toBe(
    renderPrompt(
      'task',
      {
        persona: '',
        skillCatalog: null,
        owner: { name: 'Robin' },
        task: {
          name: 'Tide tables',
          brief: 'Find the high tides for Saturday.',
          reportTargetSentence: '',
        },
      },
      {},
    ),
  );
});

test('it names a task missing from the directory by its ID, with an empty brief', () => {
  const ctx = setupTest();

  const prompt = renderSessionPrompt(
    { kind: 'task', startedBy: 'conversation', report: 'wake' },
    {
      taskID: 'k3vq8m2xpa',
      persona: '',
      skillCatalog: null,
      ownerName: 'the owner',
      messaging: ctx.emptyMessaging,
      prompts: {},
      report: null,
    },
  );

  expect(prompt).toStartWith('You are "k3vq8m2xpa", a task working for the owner.');
});

test.each([
  [
    'a definition task run that reports to the conversation',
    { mode: 'wake', target: 'conversation' },
    ' Your report goes to Aria, in the chat with Robin.',
  ],
  [
    'a started task that reports to its starter',
    { mode: 'next_turn', target: 'w2n8d5hc4r' },
    ' Your report goes to task: Moon phases.',
  ],
  ['a task run under the report mode none', { mode: 'none', target: 'conversation' }, ''],
  ['a task run with no target', { mode: 'wake', target: null }, ''],
] as const)('it fills the report target sentence for %s', (_label, report, sentence) => {
  const ctx = setupTest();

  const prompt = renderSessionPrompt(
    { kind: 'task', startedBy: 'conversation', report: 'wake' },
    {
      taskID: 'k3vq8m2xpa',
      persona: '',
      skillCatalog: null,
      ownerName: 'Robin',
      messaging: ctx.messagingOfThree,
      prompts: {},
      report,
    },
  );

  expect(prompt).toInclude(
    `with a short summary.${sentence} Calling it ends this run of your task. You read any message that comes for you after that in your next run, and you report again when its work is done.`,
  );
});

test('it fills no report target sentence for a step with no open task run', () => {
  const ctx = setupTest();

  const prompt = renderSessionPrompt(
    { kind: 'task', startedBy: 'conversation', report: 'wake' },
    {
      taskID: 'k3vq8m2xpa',
      persona: '',
      skillCatalog: null,
      ownerName: 'Robin',
      messaging: ctx.messagingOfThree,
      prompts: {},
      report: null,
    },
  );

  expect(prompt).toInclude(
    'with a short summary. Calling it ends this run of your task. You read any message that comes for you after that in your next run, and you report again when its work is done.',
  );
});

test.each([
  { kind: 'call', callID: 'c1', prompt: 'You are on a call.' },
  { kind: 'task', startedBy: 'conversation', report: 'wake' },
] as const)('it omits the conversation tool groups from a $kind prompt', (frame) => {
  const ctx = setupTest();

  const prompt = renderSessionPrompt(frame, {
    taskID: 'conversation',
    persona: 'You tend the garden.',
    skillCatalog: null,
    ownerName: 'Robin',
    messaging: ctx.emptyMessaging,
    prompts: {},
    report: null,
    deferredTools: [{ id: 'boxxy', text: '2 tools' }],
  });

  expect(prompt).not.toContain('- boxxy: 2 tools');
});

test('it lists the deferred tool groups in the conversation prompt', () => {
  const ctx = setupTest();

  const prompt = renderSessionPrompt(
    { kind: 'conversation' },
    {
      taskID: 'conversation',
      persona: 'You are nixie.',
      skillCatalog: null,
      ownerName: 'Robin',
      messaging: ctx.emptyMessaging,
      prompts: {},
      report: null,
      deferredTools: [{ id: 'phone', text: 'your own number, to read and send texts.' }],
    },
  );

  expect(prompt).toContain(
    'Tools you load when you need them, by group:\n- phone: your own number, to read and send texts.',
  );
});
