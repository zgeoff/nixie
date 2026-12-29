import type { createStandInBrowser } from '@heynixie/secrets/test-utils';
import invariant from 'tiny-invariant';
import type { Checkout, CheckoutField, CheckoutTotal, CheckoutView, Landing } from '../types.ts';

type FakeLanding = Omit<Landing, 'origin'> & { readonly origin?: string };

interface FakeCheckout {
  readonly viewID: string;

  // https://shop.example by default
  readonly origin?: string;

  // one field for each part of a card, by default
  readonly fields?: readonly CheckoutField[];

  // What the control E4 shows, such as 8.00 EUR, by default.
  readonly total?: Pick<CheckoutTotal, 'amount' | 'currency'> | null;

  // What the control E4 shows now, where it changed since the assistant read the page.
  readonly nowShows?: string;
  readonly submitPostsTo?: string;

  // What the page reads once it is filled, with {E1} where the value of a control shows.
  readonly text?: string;

  // Where the press leads: the shop's thanks page by default, or null when nixie can't see it.
  readonly landing?: Partial<FakeLanding> | null;

  // Controls that the page lost since the assistant read it.
  readonly missing?: readonly string[];

  // Runs once the card is typed and before the press.
  readonly beforeSubmit?: () => void;

  // Set, the browser fails with it once the card is typed.
  readonly failure?: string;
}

const DESKTOP = { type: 'purse.desktop', id: 'desktop-1' } as const;

// The checkouts that the assistant read, over the browser that secrets hands values to. The view of a
// page is its own tab, and E9 pays. Every press of E9 is one charge of the shop.
export function createFakeCheckouts(
  browser: Pick<ReturnType<typeof createStandInBrowser>, 'changePage' | 'goTo' | 'readText'>,
) {
  const pages = new Map<string, FakeCheckout>();
  const views = new Map<string, CheckoutView>();

  // What each look at a landing was told of the approved frames.
  const landingAsks: (readonly string[])[] = [];

  return {
    landingAsks,
    show: (page: FakeCheckout) => {
      const origin = page.origin ?? 'https://shop.example';
      const total = page.total === undefined ? { amount: '8.00', currency: 'EUR' } : page.total;
      const text = total === null ? '' : `${total.amount} ${total.currency ?? '$'}`;

      const fields = page.fields ?? [
        buildCardField({ control: 'E1', role: 'card-number', origin }),
        buildCardField({ control: 'E2', role: 'card-expiry', origin }),
        buildCardField({ control: 'E3', role: 'card-code', origin }),
      ];

      const frames = fields
        .filter((field) => field.origin !== origin)
        .map((field) => [field.control, { origin: field.origin, depth: field.depth }] as const);

      pages.set(page.viewID, page);

      views.set(page.viewID, {
        tab: page.viewID,
        origin,
        host: new URL(origin).hostname,
        desktop: DESKTOP,
        picture: null,
        controls: [
          ...fields.map((field) => ({ control: field.control, point: null })),
          {
            control: 'E9',
            point: { x: 0.5, y: 0.75 },
            ...(page.submitPostsTo === undefined ? {} : { postsTo: page.submitPostsTo }),
          },
        ],
        fields,
        total: total === null ? null : { ...total, control: 'E4', text },
      });

      browser.goTo(page.viewID, {
        origin,
        text: page.text ?? '',
        shows: { E4: page.nowShows ?? text },
        frames: Object.fromEntries(frames),
        ...(page.submitPostsTo === undefined ? {} : { submitPostsTo: page.submitPostsTo }),
        ...(page.missing === undefined ? {} : { missing: page.missing }),
        ...(page.beforeSubmit === undefined ? {} : { beforeSubmit: page.beforeSubmit }),
        ...(page.failure === undefined ? {} : { failure: page.failure }),
      });
    },

    // Leaves the view of a page behind, as a new browser does.
    close: (viewID: string) => {
      views.delete(viewID);
    },
    buildCheckout: (fill: Checkout<CheckoutView>['fill']): Checkout<CheckoutView> => ({
      viewType: 'purse.view',
      readView: (_wired, viewID) => Promise.resolve(views.get(viewID) ?? null),
      fill,
      readLanding: (view, asked) => {
        const page = pages.get(view.tab);

        invariant(page !== undefined, 'the view is of a page');

        landingAsks.push(asked.paymentOrigins);

        return page.landing === null
          ? Promise.reject(new Error('the browser closed'))
          : Promise.resolve({
              origin: view.origin,
              hasMoved: true,
              hasCardField: false,
              bankCheck: 'none',
              ...page.landing,
            });
      },
      readPageCopy: (view) =>
        Promise.resolve(new TextEncoder().encode(`<p>${browser.readText(view.tab)}</p>`)),
    }),
  };
}

// A field of the shop's own page, whose form sends to the shop.
export function buildCardField(
  field: Partial<CheckoutField> & Pick<CheckoutField, 'control' | 'role'>,
): CheckoutField {
  const origin = field.origin ?? 'https://shop.example';

  return { origin, depth: 0, postsTo: origin, skipped: null, ...field };
}
