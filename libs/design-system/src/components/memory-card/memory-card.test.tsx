import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { MemoryItem } from '../types.ts';
import { MemoryCard } from './memory-card.tsx';

function setupTest(changes: Partial<MemoryItem> = {}) {
  const handlers = {
    onClose: mock(() => {}),
    onForget: mock(() => {}),
    onKeep: mock<(isKept: boolean) => void>(),
    onPutAway: mock<(isPutAway: boolean) => void>(),
    onSave: mock<(text: string) => void>(),
    onSeeOrigin: mock(() => {}),
    onSetEnd: mock(() => {}),
    onShowRelated: mock(() => {}),
  };

  const memory: MemoryItem = {
    id: 'fern',
    isKept: false,
    isPutAway: false,
    learnedIn: 'May',
    learnedOn: '3 May',
    origin: 'told',
    text: 'The fern likes shade.',
    ...changes,
  };

  const rendered = render(<MemoryCard {...handlers} memory={memory} />);

  return {
    field: rendered.getByRole('textbox', { name: 'What I remember' }),
    handlers,
    rendered,
    user: userEvent.setup(),
  };
}

test('it opens with the focus in its words', () => {
  const ctx = setupTest();

  expect(document.activeElement).toBe(ctx.field);
});

test('it saves the new words without the space round them', async () => {
  const ctx = setupTest();

  await ctx.user.clear(ctx.field);
  await ctx.user.type(ctx.field, ' The fern likes sun. ');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Save' }));

  expect(ctx.handlers.onSave.mock.calls).toStrictEqual([['The fern likes sun.']]);
});

test('it saves on Enter', async () => {
  const ctx = setupTest();

  await ctx.user.type(ctx.field, ' And rain.{Enter}');

  expect(ctx.handlers.onSave.mock.calls).toStrictEqual([['The fern likes shade. And rain.']]);
});

test('it has nothing to save until the words change', () => {
  const ctx = setupTest();

  expect(ctx.rendered.getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBeTrue();
});

test('it saves no empty memory', async () => {
  const ctx = setupTest();

  await ctx.user.clear(ctx.field);
  await ctx.user.type(ctx.field, '{Enter}');

  expect(ctx.handlers.onSave).not.toHaveBeenCalled();
});

test('it closes without saving from Leave it as it was', async () => {
  const ctx = setupTest();

  await ctx.user.type(ctx.field, ' Or not.');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Leave it as it was' }));

  expect([
    ctx.handlers.onClose.mock.calls.length,
    ctx.handlers.onSave.mock.calls.length,
  ]).toStrictEqual([1, 0]);
});

test('it closes on Escape', async () => {
  const ctx = setupTest();

  await ctx.user.keyboard('{Escape}');

  expect(ctx.handlers.onClose).toHaveBeenCalledTimes(1);
});

test('it asks before it forgets', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Forget it for good' }));

  expect([
    ctx.rendered.queryByRole('group', { name: 'Forget it for good?' }) !== null,
    ctx.handlers.onForget.mock.calls,
  ]).toStrictEqual([true, []]);
});

test('it forgets once the user says so again', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Forget it for good' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Forget it' }));

  expect(ctx.handlers.onForget).toHaveBeenCalledTimes(1);
});

test('it stays open on Escape from the question, with the focus back on Forget', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Forget it for good' }));
  await ctx.user.keyboard('{Escape}');

  expect([ctx.handlers.onClose.mock.calls, document.activeElement]).toStrictEqual([
    [],
    ctx.rendered.getByRole('button', { name: 'Forget it for good' }),
  ]);
});

test('it brings back a memory that was put away', async () => {
  const ctx = setupTest({ isPutAway: true });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Bring it back' }));

  expect(ctx.handlers.onPutAway.mock.calls).toStrictEqual([[false]]);
});

test('it takes a kept memory off its mind', async () => {
  const ctx = setupTest({ isKept: true });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Take it off my mind' }));

  expect(ctx.handlers.onKeep.mock.calls).toStrictEqual([[false]]);
});
