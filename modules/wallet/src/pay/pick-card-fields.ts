import type { FillRequest } from '@heynixie/secrets';
import type { CheckoutField, CheckoutView } from '../types.ts';
import type { CardControls } from './card-controls.ts';

type CardField = NonNullable<FillRequest['cardFields']>[number];

type Part = CardField['part'];

const ROLES: Readonly<Record<Part, string>> = {
  number: 'card-number',
  expiry: 'card-expiry',
  expiryMonth: 'card-expiry-month',
  expiryYear: 'card-expiry-year',
  securityCode: 'card-code',
};

export interface CardFields {
  readonly controls: readonly CardField[];
  readonly frames: readonly string[];
  readonly destinations: readonly string[];
  readonly hasUnmarked: boolean;
}

export function pickCardFields(
  view: Pick<CheckoutView, 'fields' | 'origin'>,
  asked: CardControls = {},
  submitOrigin?: string | null,
): CardFields | null {
  if (!view.origin.startsWith('https://')) {
    return null;
  }

  const usable = view.fields.filter(
    (field) => field.depth <= 1 && field.origin.startsWith('https://'),
  );

  const parts: readonly Part[] =
    asked.expiryMonth === undefined && asked.expiryYear === undefined
      ? ['number', 'expiry', 'securityCode']
      : ['number', 'expiryMonth', 'expiryYear', 'securityCode'];

  const controls: CardField[] = [];

  const frames = new Set<string>();
  const destinations = new Set<string>();

  let hasUnmarked = false;

  for (const part of parts) {
    const askedControl = part === 'securityCode' ? asked.code : asked[part];
    const field = findField(usable, ROLES[part], askedControl);

    if (field === null || controls.some((picked) => picked.control === field.control)) {
      return null;
    }

    controls.push({ control: field.control, part });
    frames.add(field.origin);
    destinations.add(field.origin);

    if (field.postsTo !== null) {
      destinations.add(field.postsTo);
    }

    hasUnmarked ||= field.role !== ROLES[part];
  }

  if (submitOrigin !== undefined && submitOrigin !== null) {
    destinations.add(submitOrigin);
  }

  frames.delete(view.origin);
  destinations.delete(view.origin);

  return { controls, frames: [...frames], destinations: [...destinations], hasUnmarked };
}

function findField(
  fields: readonly CheckoutField[],
  role: string,
  control: string | undefined,
): CheckoutField | null {
  const [only, another] = fields.filter((field) =>
    control === undefined
      ? field.role === role && field.skipped === null
      : field.control === control,
  );

  return only === undefined || another !== undefined ? null : only;
}
