import { z } from 'zod';

export const computerConfigSchema = z.strictObject({
  // a hold on the desktop with no input from its device this long ends, as `idle`
  idle_hand_back_minutes: z.number().int().positive().default(30),

  // an ask for a take-over that no one answers this long closes, as `expired`
  handover_expiry_minutes: z.number().int().positive().default(60),

  // the service that answers a widget a page shows in place of a person; the key names the
  // settings entry that holds it. Unset means a challenge reaches the assistant, which hands the
  // computer to the user.
  captcha_solver: z
    .strictObject({
      service: z.literal('capsolver'),
      key: z.string().min(1),
    })
    .optional(),

  // the locale the browser's pages show, such as en-AU; unset keeps Chromium's own
  locale: z
    .string()
    .refine(isLocale, { message: 'expected a language tag, such as en-AU' })
    .optional(),
});

// a BCP 47 tag's shape: a language, then subtags such as a script, a region or a variant, with no
// singleton last. The built-in validators reject some registered tags, such as zh-cmn-Hans, so
// check only the shape.
function isLocale(value: string): boolean {
  const subtags = value.split('-');

  if (subtags.some((subtag) => subtag === '')) {
    return false;
  }

  const [first = '', ...rest] = subtags;

  if (!/^(?:[A-Za-z]{2,8}|[ix])$/u.test(first)) {
    return false;
  }

  return rest.every((subtag, index) =>
    subtag.length === 1 ? index < rest.length - 1 : /^[A-Za-z0-9]{2,8}$/u.test(subtag),
  );
}
