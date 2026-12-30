import { z } from 'zod';
import { STORY_CHECKOUT, STORY_MARK, STORY_STUCK_CHECKOUT } from './constants.ts';
import { openStoryPage } from './open-story-page.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// The rates of a day, a subscription that was paid and then cancelled, a payment that nobody can tell the end of
// and that the user marked as never charged, one the assistant marked paid, and one whose item the user forgot.
export const WALLET_STORY: StoryPart = {
  feature: 'wallet',

  // the code of each currency
  dataKeys: ['clear.dollars'],
  write: async (nixie) => {
    await nixie.act('vault.add', {
      kind: 'card',
      label: 'Garden card',
      number: '4000 0000 0000 0002',
      expiry: '09/31',
      code: '123',
    });

    await nixie.runWorker('wallet.rates');

    const box = await writePayment(nixie, STORY_CHECKOUT, {
      item: 'a box a month',
      repeats: 'monthly',
    });

    await nixie.actAs('assistant', 'wallet.cancel', { purchaseID: box });

    const apron = await writePayment(nixie, STORY_STUCK_CHECKOUT, { item: 'one apron' });

    await nixie.act('wallet.mark-not-charged', { purchaseID: apron });

    const gloves = await writePayment(nixie, STORY_STUCK_CHECKOUT, { item: 'a pair of gloves' });

    await nixie.actAs('assistant', 'wallet.mark-paid', { purchaseID: gloves });

    const gift = await writePayment(nixie, STORY_CHECKOUT, { item: 'a birthday trowel' });

    await nixie.act('wallet.forget', { purchaseID: gift });
  },
  reads: [
    { operation: 'wallet.read', input: {} },
    { operation: 'wallet.read', input: { month: '2026-02' } },
  ],
};

interface Bought {
  readonly item: string;
  readonly repeats?: 'monthly';
}

const purchase = z.object({ purchaseID: z.string() });

async function writePayment(nixie: StoryNixie, url: string, bought: Bought): Promise<string> {
  const viewID = await openStoryPage(nixie, url);

  const paid = await nixie.actAs('assistant', 'wallet.pay', {
    viewID,
    submit: 'E7',
    amount: { value: '12.50', currency: 'EUR' },
    ...bought,
    item: `${STORY_MARK} ${bought.item}`,
  });

  return purchase.parse(paid).purchaseID;
}
