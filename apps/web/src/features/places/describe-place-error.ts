import { match } from 'ts-pattern';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pickField } from '../../system/utils/pick-field.ts';

// Why nixie changed nothing, in words for this page. The lead says what did not happen, for a failure
// that is no refusal of the place itself.
export function describePlaceError(lead: string, error: unknown): string {
  const refused =
    error instanceof ActionFailureError && error.result.kind === 'refused'
      ? error.result.refusal
      : null;

  // marking takes a list, and this page sends it one place
  const listed = pickField(refused, 'places');
  const refusal: unknown = Array.isArray(listed) ? listed[0] : refused;
  const place = String(pickField(refusal, 'place'));

  return match(pickField(refusal, 'kind'))
    .with(
      'unreadable',
      () =>
        `nixie can't read “${place}” as a place. Write a site, an email address, a mail domain such as @shop.example, or a phone number with its country, such as +44 7700 900123.`,
    )
    .with(
      'public-suffix',
      () => `“${place}” would cover every site that ends in it. Write one site instead.`,
    )
    .with('yours', () => `“${place}” is one of your own places, so you can't change it here.`)
    .with(
      'blocked',
      () => 'This place is blocked. To lift the block, press Mark known beside it in the list.',
    )
    .with('not-blocked', () => "This place isn't blocked any more.")
    .with('missing', () => 'This place is no longer on the list.')
    .otherwise(() => describePressError(lead, error));
}
