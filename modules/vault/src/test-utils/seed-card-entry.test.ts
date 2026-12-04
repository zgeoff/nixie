import { expect, test } from 'bun:test';
import { seedCardEntry } from './seed-card-entry';
import { startTestVault } from './start-test-vault';

test('it seeds a card entry that the vault reads as a card', async () => {
  const api = await startTestVault();
  const account = await seedCardEntry(api.vault.context);
  const facts = await api.vault.readEntryFacts(account);

  expect(facts).toMatchObject({ account, kind: 'card', state: 'ready', origins: [] });
});

test('it seeds each card entry in the default group', async () => {
  const api = await startTestVault();
  const account = await seedCardEntry(api.vault.context);
  const facts = await api.vault.readEntryFacts(account);

  expect(facts?.groupName).toBe('household');
});
