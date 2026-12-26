import type { CheckoutField, CheckoutView } from '../types.ts';

export interface CardFields {
  // the controls that each part of the card goes into
  readonly number: string;
  readonly expiry: string;
  readonly code: string;

  // the site of each frame that holds one of them, such as https://pay.example
  readonly frames: readonly string[];
}

export type PickedFields =
  | { readonly kind: 'picked'; readonly fields: CardFields }
  | { readonly kind: 'no-card-field' }

  // a form sends to a site that is neither the shop nor its frame's
  | { readonly kind: 'posts-elsewhere' };

// The one field for each part of a card. A page that shows a part twice, or not at all, takes no card.
export function pickCardFields(view: Pick<CheckoutView, 'fields' | 'origin'>): PickedFields {
  const usable = view.fields.filter(
    (field) =>
      field.skipped === null &&
      field.depth <= 1 &&
      field.origin.startsWith('https://') &&
      !isPostedElsewhere(field, view.origin),
  );

  const number = findOnly(usable, 'card-number');
  const expiry = findOnly(usable, 'card-expiry');
  const code = findOnly(usable, 'card-code');

  if (number === null || expiry === null || code === null || !view.origin.startsWith('https://')) {
    return view.fields.some((field) => isPostedElsewhere(field, view.origin))
      ? { kind: 'posts-elsewhere' }
      : { kind: 'no-card-field' };
  }

  const origins = new Set([number, expiry, code].map((field) => field.origin));

  origins.delete(view.origin);

  return {
    kind: 'picked',
    fields: {
      number: number.control,
      expiry: expiry.control,
      code: code.control,
      frames: [...origins],
    },
  };
}

const CARD_ROLES: ReadonlySet<string> = new Set(['card-number', 'card-expiry', 'card-code']);

// The browser gives a field whose form sends elsewhere no role, so its reason may be all there is.
function isPostedElsewhere(field: CheckoutField, origin: string): boolean {
  return (
    (field.role === null || CARD_ROLES.has(field.role)) &&
    field.postsTo !== null &&
    field.postsTo !== origin &&
    field.postsTo !== field.origin
  );
}

function findOnly(fields: readonly CheckoutField[], role: string): CheckoutField | null {
  const [only, another] = fields.filter((field) => field.role === role);

  return only === undefined || another !== undefined ? null : only;
}
