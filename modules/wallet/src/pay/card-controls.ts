import { z } from 'zod';

const control = z.string().min(1).max(200).exactOptional();

export const cardControls = z
  .strictObject({
    number: control.describe(
      'The control for the card number, such as E3. Leave it out to use the page’s marked number field.',
    ),
    code: control.describe(
      'The control for the security code, such as E6. Leave it out to use the page’s marked code field.',
    ),
    expiry: control.describe(
      'The control for a single expiry field, such as E4. Leave it out to use the marked expiry field or to name both expiryMonth and expiryYear.',
    ),
    expiryMonth: control.describe(
      'The control for a separate expiry month field, such as E4. Give it with expiryYear and leave expiry out.',
    ),
    expiryYear: control.describe(
      'The control for a separate expiry year field, such as E5. Give it with expiryMonth and leave expiry out.',
    ),
  })
  .refine(
    (card) =>
      (card.expiryMonth === undefined && card.expiryYear === undefined) ||
      (card.expiry === undefined &&
        card.expiryMonth !== undefined &&
        card.expiryYear !== undefined),
    'Give the control for expiry or both controls for expiryMonth and expiryYear.',
  );

export type CardControls = z.infer<typeof cardControls>;
