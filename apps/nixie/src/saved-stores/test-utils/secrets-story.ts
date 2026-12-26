import { z } from 'zod';
import { HOUR_MS } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

const KEPT = [
  'bulb-shop',
  'tool-shop',
  'weather-station',
  'map',
  'ledger',
  'gate',
  'gift-card',
  'shed-door',
  'workbench',
  'potting-bench',
  'market-client',
  'orchard-account',
  'meadow-account',
  'marsh-account',
  'greenhouse-key',
  'cold-frame-key',
  'nursery-login',
  'bank-card',
];

// Secrets that go to every kind of place, sign-ins that are renewed, replaced, ended and not answered,
// a removal for each answer a provider gives, one secret that you forgot, and removals that still wait
// for their provider. The shed keeps them all.
export const SECRETS_STORY: StoryPart = {
  feature: 'secrets',
  write: async (nixie) => {
    for (const name of KEPT) {
      await writeSecret(nixie, name);
    }

    const replaced = await writeSecret(nixie, 'seed-shop');
    const plain = await writeSecret(nixie, 'bulb-shop');
    const withdrawn = await writeSecret(nixie, 'seed-shop');

    await nixie.act('shed.replace', { ref: replaced });

    const agreed = await writeSecret(nixie, 'hill-account');
    const refused = await writeSecret(nixie, 'pond-account');
    const silent = await writeSecret(nixie, 'wood-account');
    const unsure = await writeSecret(nixie, 'moor-account');

    await writeForgottenSecret(nixie, 'map');

    // A sign-in that nobody used for 7 days is renewed.
    nixie.advance(8 * 24 * HOUR_MS);

    await nixie.runWorker('secrets.renew-sign-ins');

    for (const ref of [plain, agreed, refused, silent]) {
      await nixie.act('shed.remove', { ref });
    }

    await nixie.runWorker('secrets.remove-secrets');

    // The worker erases a removed secret, so only ones it hasn't reached still hold their events.
    await nixie.act('shed.remove', { ref: withdrawn });
    await nixie.act('shed.remove', { ref: unsure });
  },
  reads: [{ operation: 'shed.list', input: {} }],
};

const kept = z.object({ ref: z.string() });

async function writeSecret(nixie: StoryNixie, name: string): Promise<string> {
  const secret = await nixie.act('shed.keep', { name });

  return kept.parse(secret).ref;
}

const subject = z.object({ type: z.string(), id: z.string() });
const actionRecord = z.object({ sources: z.array(subject) });
const activityPage = z.object({ records: z.tuple([actionRecord]) });

// A secret and its sites are events under IDs that the shed never sees, so the forget takes them from
// the record of the action that kept it.
async function writeForgottenSecret(nixie: StoryNixie, name: string): Promise<void> {
  await writeSecret(nixie, name);

  const page = await nixie.act('kernel.activity', { newestFirst: true, limit: 1 });

  const [record] = activityPage.parse(page).records;

  for (const source of record.sources) {
    await nixie.act('kernel.forget', { subject: source });
  }
}
