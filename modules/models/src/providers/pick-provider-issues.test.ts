import { expect, test } from 'bun:test';
import { pickProviderIssues } from './pick-provider-issues.ts';

function setupTest() {
  return {
    connected: {
      id: 'shed',
      name: 'Shed Models',
      isConnected: true,
      isEnded: false,
      isRefused: false,
    },
  };
}

test.each([
  { title: 'works', changed: {} },
  { title: 'is not connected', changed: { isConnected: false, isRefused: true } },
])('it finds no issue with a provider that $title', (row) => {
  const ctx = setupTest();

  expect(pickProviderIssues([{ ...ctx.connected, ...row.changed }])).toStrictEqual({
    isReady: true,
  });
});

test.each([
  {
    title: 'refused its key',
    changed: { isRefused: true },
    text: 'Shed Models refused its key.',
  },
  {
    title: 'ended its sign-in',
    changed: { isEnded: true },
    text: 'Shed Models ended its sign-in.',
  },
])('it finds an issue that only you can fix for a provider that $title', (row) => {
  const ctx = setupTest();

  expect(pickProviderIssues([{ ...ctx.connected, ...row.changed }])).toStrictEqual({
    isReady: false,
    issues: [{ key: 'shed', text: row.text, needsUser: true }],
  });
});
