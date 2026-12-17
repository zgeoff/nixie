import { expect, test } from 'bun:test';
import type { Outcome } from '../../types.ts';
import { createOutcomeWaiters } from './create-outcome-waiters.ts';

test('it tells each listener of a send its outcome', () => {
  const waiters = createOutcomeWaiters();
  const heard: Outcome<unknown>[] = [];

  waiters.add('s-1', (outcome) => {
    heard.push(outcome);
  });

  waiters.add('s-1', (outcome) => {
    heard.push(outcome);
  });

  waiters.resolve('s-1', { kind: 'failed', reason: 'mailbox full' });

  expect(heard).toStrictEqual([
    { kind: 'failed', reason: 'mailbox full' },
    { kind: 'failed', reason: 'mailbox full' },
  ]);
});

test('it tells a listener nothing about another send', () => {
  const waiters = createOutcomeWaiters();
  const heard: Outcome<unknown>[] = [];

  waiters.add('s-1', (outcome) => {
    heard.push(outcome);
  });

  waiters.resolve('s-2', { kind: 'failed', reason: 'mailbox full' });

  expect(heard).toStrictEqual([]);
});

test('it tells a removed listener nothing', () => {
  const waiters = createOutcomeWaiters();
  const heard: Outcome<unknown>[] = [];

  const remove = waiters.add('s-1', (outcome) => {
    heard.push(outcome);
  });

  remove();

  waiters.resolve('s-1', { kind: 'failed', reason: 'mailbox full' });

  expect(heard).toStrictEqual([]);
});
