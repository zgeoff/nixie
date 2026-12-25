import { match } from 'ts-pattern';
import type { PlaceRefusal } from './place-refusal.ts';

export function describePlaceRefusal(refusal: PlaceRefusal): string {
  return match(refusal)
    .with(
      { kind: 'unreadable' },
      (bad) =>
        `"${bad.place}" is no site, address, mail domain or phone number that nixie can read. Write an address alone, with no name around it, and a number with its country, such as +44 7700 900123.`,
    )
    .with(
      { kind: 'public-suffix' },
      (bad) =>
        `${bad.place} would cover every site under a public suffix, such as co.uk. Name one site.`,
    )
    .with(
      { kind: 'yours' },
      (bad) =>
        `${bad.place} comes from an account or a number that nixie is connected to, so the list of places can't change it.`,
    )
    .with({ kind: 'blocked' }, () => 'That place is blocked. The block has to be lifted first.')
    .with({ kind: 'not-blocked' }, () => "That place isn't blocked.")
    .with({ kind: 'missing' }, () => 'No place on the list has that ID.')
    .with({ kind: 'twice' }, (bad) => `${bad.place} is in the proposal twice. Name it once.`)
    .with(
      { kind: 'not-listed' },
      (bad) => `${bad.place} isn't on the list, so it takes a proposal. Use places_propose.`,
    )
    .with({ kind: 'already' }, () => 'That place is blocked already.')
    .with(
      { kind: 'assistant-acting' },
      () =>
        'The assistant is acting in a browser, which could be showing this page, so nothing here changes until it is done.',
    )
    .exhaustive();
}
