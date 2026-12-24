import { expect, test } from 'bun:test';
import { pickAlwaysAsk } from './pick-always-ask.ts';

interface AskRow {
  readonly title: string;
  readonly consent: Partial<Parameters<typeof pickAlwaysAsk>[0]>;
  readonly widensAccess: boolean;
  readonly reason: string | null;
}

test.each<AskRow>([
  {
    title: 'asks about one that widens access',
    consent: {},
    widensAccess: true,
    reason: 'it widens access, so it always asks',
  },
  { title: 'leaves any other to the rules', consent: {}, widensAccess: false, reason: null },
  {
    title: 'asks about one named by its effect',
    consent: { alwaysAsk: ['vault.widen'] },
    widensAccess: false,
    reason: 'vault.add-site always asks',
  },
  {
    title: 'asks about one named by its operation',
    consent: { alwaysAsk: ['vault.add-site'] },
    widensAccess: false,
    reason: 'vault.add-site always asks',
  },
  {
    title: 'leaves one that widens to the rules when the distribution does',
    consent: { widensAccess: 'by-rule' },
    widensAccess: true,
    reason: null,
  },
  {
    title: 'leaves one that widens to the rules when its actor may widen by rule',
    consent: { widenByRule: [{ actorID: 'assistant', operations: ['vault.add-site'] }] },
    widensAccess: true,
    reason: null,
  },
  {
    title: 'asks about a named one though its actor may widen by rule',
    consent: {
      alwaysAsk: ['vault.widen'],
      widenByRule: [{ actorID: 'assistant', operations: ['vault.add-site'] }],
    },
    widensAccess: true,
    reason: 'vault.add-site always asks',
  },
  {
    title: 'asks when another actor may widen by rule',
    consent: { widenByRule: [{ actorID: 'host', operations: ['vault.add-site'] }] },
    widensAccess: true,
    reason: 'it widens access, so it always asks',
  },
])('it $title', (row) => {
  const reason = pickAlwaysAsk(
    { alwaysAsk: [], widensAccess: 'ask', widenByRule: [], ...row.consent },
    {
      operation: 'vault.add-site',
      effects: ['vault.widen'],
      actorID: 'assistant',
      widensAccess: row.widensAccess,
    },
  );

  expect(reason).toBe(row.reason);
});
