import { expect, test } from 'bun:test';
import { renderPrompt } from './render-prompt.ts';

test('it renders the frame with the task name and the report rule, with no persona and no brief', () => {
  expect(
    renderPrompt(
      'task',
      {
        persona: '',
        owner: { name: 'Robin' },
        task: { name: 'Compare kettles', brief: 'Find three.' },
      },
      {},
    ),
  ).toBe(
    'You are "Compare kettles", a task working for Robin.\n\nYou\'re running on your own, and nobody reads what you write between tool calls. When you\'ve done what your brief asks, end your turn with a short summary: your final answer is your report. A turn that ends with no text ends the task with no report.',
  );
});

test('it puts a persona before the frame', () => {
  expect(
    renderPrompt(
      'task',
      {
        persona: 'You are Pip.',
        owner: { name: 'Robin' },
        task: { name: 'Plan', brief: 'Plan it.' },
      },
      {},
    ),
  ).toStartWith('You are Pip.\n\nYou are "Plan", a task working for Robin.');
});

test('it renders the same prompt whatever the brief says, so every turn of a task reads one text', () => {
  const owner = { name: 'Robin' };

  expect(
    renderPrompt('task', { persona: '', owner, task: { name: 'Plan', brief: 'One brief.' } }, {}),
  ).toBe(
    renderPrompt(
      'task',
      { persona: '', owner, task: { name: 'Plan', brief: 'Another brief.' } },
      {},
    ),
  );
});

test('it resolves the brief path of an override to the brief, and keeps template slots in it as text', () => {
  expect(
    renderPrompt(
      'task',
      {
        persona: '',
        owner: { name: 'Robin' },
        task: { name: 'Plan', brief: 'Read {{ persona }}.' },
      },
      { task: { parts: { instructions: 'Your brief: {{ task.brief }}' }, template: null } },
    ),
  ).toEndWith('no report.\n\nYour brief: Read {{ persona }}.');
});

test('it resolves the report target path of a v1 override to nothing, since a report always goes to the conversation', () => {
  expect(
    renderPrompt(
      'task',
      { persona: '', owner: { name: 'Robin' }, task: { name: 'Plan', brief: 'Plan it.' } },
      {
        task: {
          parts: { instructions: 'Report.{{ task.reportTargetSentence }} Done.' },
          template: null,
        },
      },
    ),
  ).toEndWith('\n\nReport. Done.');
});
