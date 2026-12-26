import type { FakeDesktop } from '@heynixie/computer/test-utils';
import invariant from 'tiny-invariant';
import { buildCheckoutPage } from './build-checkout-page.ts';

interface CheckoutSite {
  readonly address: string;

  // What was typed into the number, the expiry and the code, for each time the shop was paid.
  readonly charges: (readonly string[])[];
}

const ORIGIN = 'https://seeds.example';
const CHECKOUT = `${ORIGIN}/checkout`;
const THANKS = `${ORIGIN}/thanks`;

// Puts a shop at https://seeds.example into the desktop's web. It takes 12.50 EUR from whatever card it
// gets, and its page after that repeats the card in plain text.
export function createCheckoutSite(desktop: FakeDesktop): CheckoutSite {
  const charges: (readonly string[])[] = [];

  desktop.web.set(CHECKOUT, buildCheckoutPage(CHECKOUT));

  desktop.reply = async (ask) => {
    if (ask.kind === 'read-landing') {
      const address = desktop.readPage(ask.tab).address;
      const isPaid = address === THANKS;

      return {
        kind: 'landing',
        origin: ORIGIN,
        address,
        hasMoved: isPaid,
        hasPasswordField: false,
        hasCardField: !isPaid,
        bankCheck: 'none',
      };
    }

    if (ask.kind !== 'type-secrets') {
      return null;
    }

    const answer = await desktop.question({
      kind: 'open-fill',
      ask: 1,
      origin: ORIGIN,
      controls: ask.fields.map((control) => ({ control, origin: ORIGIN, depth: 0 })),
    });

    if (answer.kind !== 'open-fill' || answer.values === null) {
      return {
        kind: 'typed-secrets',
        hasFilled: false,
        stoppedAt: { kind: 'changed' },
        text: null,
      };
    }

    const tab = desktop.tabs.get(ask.tab);

    invariant(tab, 'the fill names an open tab');

    const typed = new Map(answer.values.map((one) => [one.control, one.value]));

    const card = ['E4', 'E5', 'E6'].map((control) => typed.get(control) ?? '');

    charges.push(card);
    desktop.web.set(THANKS, { text: `Thank you. You paid with ${card.join(' ')}.` });

    tab.address = THANKS;
    tab.page += 1;

    return {
      kind: 'typed-secrets',
      hasFilled: true,
      stoppedAt: null,
      text: desktop.readPage(ask.tab).text,
    };
  };

  return { address: CHECKOUT, charges };
}
