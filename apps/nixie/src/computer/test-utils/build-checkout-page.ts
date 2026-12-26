import { buildControl } from '@heynixie/computer/test-utils';
import type { FakePage } from '@heynixie/computer/test-utils';

// A page with a card's number at E4, its expiry at E5, its code at E6, the button that pays at E7 and
// a total of 12.50 EUR at E8.
export function buildCheckoutPage(address: string): FakePage {
  const origin = new URL(address).origin;

  const field = { origin, depth: 0, postsTo: origin, form: 0, skipped: null };
  const textbox = { role: 'textbox', frame: address, form: 0 };

  return {
    title: 'Pay the orchard shop',
    controls: [
      buildControl({ ...textbox, control: 'E4', name: 'Card number' }),
      buildControl({ ...textbox, control: 'E5', name: 'Expiry' }),
      buildControl({ ...textbox, control: 'E6', name: 'Security code' }),
      buildControl({ control: 'E7', name: 'Pay', frame: address, form: 0 }),
      buildControl({ control: 'E8', role: 'text', name: '12.50 EUR', frame: address }),
    ],
    fields: [
      { ...field, control: 'E4', role: 'card-number' },
      { ...field, control: 'E5', role: 'card-expiry' },
      { ...field, control: 'E6', role: 'card-code' },
    ],
    total: { control: 'E8', text: '12.50 EUR', amount: '12.50', currency: 'EUR' },
  };
}
