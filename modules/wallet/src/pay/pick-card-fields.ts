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
  code: 'card-code',
};

export interface CardFields {
  readonly controls: readonly CardField[];
  readonly frames: readonly string[];
  readonly hasUnmarked: boolean;
}

export function pickCardFields(
  view: Pick<CheckoutView, 'fields' | 'origin'>,
  asked: CardControls = {},
): CardFields | null {
  if (!view.origin.startsWith('https://')) {
    return null;
  }

  const usable = view.fields.filter(
    (field) => field.depth <= 1 && field.origin.startsWith('https://'),
  );

  const parts: readonly Part[] =
    asked.expiryMonth === undefined && asked.expiryYear === undefined
      ? ['number', 'expiry', 'code']
      : ['number', 'expiryMonth', 'expiryYear', 'code'];

  const controls: CardField[] = [];

  const origins = new Set<string>();

  let hasUnmarked = false;

  for (const part of parts) {
    const field = findField(usable, ROLES[part], asked[part]);

    if (field === null || controls.some((picked) => picked.control === field.control)) {
      return null;
    }

    controls.push({ control: field.control, part });
    origins.add(field.origin);

    if (field.postsTo !== null) {
      origins.add(field.postsTo);
    }

    hasUnmarked ||= field.role !== ROLES[part];
  }

  origins.delete(view.origin);

  return { controls, frames: [...origins], hasUnmarked };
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
