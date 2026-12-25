import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { NAME_LIMIT, PLACE_SUBJECT_TYPE, PLACE_TEXT_LIMIT, WHY_LIMIT } from '../constants.ts';
import { toOneLine } from './to-one-line.ts';

// The fields that several operations share, each with the words a model reads.
export const placeFields = {
  placeID: field
    .id(PLACE_SUBJECT_TYPE)
    .describe('The ID of a place on the list, as places_list gives it.'),
  place: z
    .string()
    .min(1)
    .max(PLACE_TEXT_LIMIT)
    .describe(
      'A site such as shop.example, a site and its subdomains such as *.shop.example, an address such as sam@shop.example, everyone at a mail domain such as @shop.example, or a phone number with its country such as +44 7700 900123.',
    ),
  name: z
    .string()
    .overwrite(toOneLine)
    .max(NAME_LIMIT)
    .refine(hasVisibleText, { error: 'Give a name with more than spaces in it.' })
    .describe('The name of the person or the place, such as Sam or the library.'),
  why: z
    .string()
    .overwrite(toOneLine)
    .min(1)
    .max(WHY_LIMIT)
    .refine(hasVisibleText, { error: 'Give a reason with more than spaces in it.' })
    .describe('Why, in one short sentence that {{ owner.name }} reads on the card.'),
};

function hasVisibleText(text: string): boolean {
  return /[^\s\p{Default_Ignorable_Code_Point}]/u.test(text);
}

export const placeOutput = z.object({
  placeID: field.id(PLACE_SUBJECT_TYPE),

  // false for a place that the list held already
  isNew: z.boolean(),
});
