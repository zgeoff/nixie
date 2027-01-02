import { expect, mock, onTestFinished, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import { subscribeToDismissal } from './subscribe-to-dismissal.ts';

// A button and the open panel it controls.
function setupTest() {
  const trigger = document.createElement('button');
  const panel = document.createElement('div');
  const dismiss = mock(() => {});

  document.body.append(trigger, panel);

  onTestFinished(() => {
    trigger.remove();
    panel.remove();
  });

  return { trigger, panel, dismiss };
}

test('it dismisses the panel on Escape, and gives the focus back to its button', () => {
  const ctx = setupTest();
  const unsubscribe = subscribeToDismissal(ctx.panel, ctx.dismiss, ctx.trigger);

  onTestFinished(unsubscribe);

  fireEvent.keyDown(document.body, { key: 'Escape' });

  expect(ctx.dismiss).toHaveBeenCalledTimes(1);
  expect(document.activeElement).toBe(ctx.trigger);
});

test('it leaves an Escape that something else took', () => {
  const ctx = setupTest();
  const unsubscribe = subscribeToDismissal(ctx.panel, ctx.dismiss, ctx.trigger);

  onTestFinished(unsubscribe);

  ctx.panel.addEventListener('keydown', (event) => {
    event.preventDefault();
  });

  fireEvent.keyDown(ctx.panel, { key: 'Escape' });

  expect(ctx.dismiss).not.toHaveBeenCalled();
});

test('it leaves Escape to a caller that names no button', () => {
  const ctx = setupTest();
  const unsubscribe = subscribeToDismissal(ctx.panel, ctx.dismiss);

  onTestFinished(unsubscribe);

  fireEvent.keyDown(ctx.panel, { key: 'Escape' });

  expect(ctx.dismiss).not.toHaveBeenCalled();
});

test('it hears no Escape once it is unsubscribed', () => {
  const ctx = setupTest();
  const unsubscribe = subscribeToDismissal(ctx.panel, ctx.dismiss, ctx.trigger);

  unsubscribe();

  fireEvent.keyDown(document.body, { key: 'Escape' });

  expect(ctx.dismiss).not.toHaveBeenCalled();
});
