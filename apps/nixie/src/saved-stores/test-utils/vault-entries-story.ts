import { z } from 'zod';
import { HOUR_MS, STORY_SIGN_UP } from './constants.ts';
import { openStoryPage } from './open-story-page.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// Accounts and a card in 2 groups, one account moved with a new password and one forgotten, a group
// that is gone again, and a sign-up that the site never finished, with a copy of its page.
export const VAULT_ENTRIES_STORY: StoryPart = {
  feature: 'vault',
  name: 'vault-entries',
  write: async (nixie) => {
    const bulbs = await writePassword(nixie, 'Bulb shop');

    await nixie.act('vault.add', {
      kind: 'card',
      label: 'Garden card',
      number: '4000 0000 0000 0002',
      expiry: '09/31',
      code: '123',
    });

    const market = await writeGroup(nixie, 'market');
    const attic = await writeGroup(nixie, 'attic');

    await nixie.act('vault.edit', {
      entryID: bulbs,
      groupID: market,
      password: 'a newer made-up word',
    });

    await nixie.act('vault.set-default-group', { groupID: market });
    await nixie.act('vault.remove-group', { groupID: attic });

    const viewID = await openStoryPage(nixie, STORY_SIGN_UP);

    await nixie.act('vault.inspect', { viewID, kind: 'password', savePage: true });

    await nixie.act('vault.sign-up', {
      viewID,
      submit: 'E6',
      label: 'Orchard shop',
      username: 'marlow of the orchard',
    });

    // A sign-up that is still unfinished after 7 days is overdue.
    nixie.advance(8 * 24 * HOUR_MS);

    await nixie.runWorker('timers.due-timers');

    // The browser signs out of the sites of a forgotten account when it next opens.
    const forgotten = await writePassword(nixie, 'Birthday trowel shop');

    await nixie.act('vault.forget', { entryID: forgotten });
  },
  reads: [
    { operation: 'vault.read-entries', input: {} },
    { operation: 'vault.list', input: {} },
  ],
};

const addedEntry = z.object({ entryID: z.string() });

async function writePassword(nixie: StoryNixie, label: string): Promise<string> {
  const added = await nixie.act('vault.add', {
    kind: 'password',
    label,
    sites: ['https://bulbs.example'],
    username: 'marlow of the orchard',
    password: 'a made-up word',
    isAssistantOwned: true,
  });

  return addedEntry.parse(added).entryID;
}

const addedGroup = z.object({ groupID: z.string() });

async function writeGroup(nixie: StoryNixie, name: string): Promise<string> {
  const added = await nixie.act('vault.add-group', { name });

  return addedGroup.parse(added).groupID;
}
