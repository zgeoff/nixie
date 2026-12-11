import { match } from 'ts-pattern';
import type { PlaceKey } from './types';

// The text of a place in a rule's destinations. A site is its host, `*.host` covers subdomains, and
// a mail domain is `*@domain` or `*@*.domain`, so the text matcher of a deny rule reads the same
// addresses that the place matcher does. The `@` start stays free for the keywords.
export function toPlaceRulePattern(key: PlaceKey): string {
  return match(key)
    .with({ kind: 'site' }, (site) => (site.subdomains ? `*.${site.domain}` : site.domain))
    .with({ kind: 'mail_domain' }, (mail) =>
      mail.subdomains ? `*@*.${mail.domain}` : `*@${mail.domain}`,
    )
    .with({ kind: 'address' }, (entry) => entry.address)
    .with({ kind: 'phone' }, (entry) => entry.e164)
    .with({ kind: 'handle' }, (entry) => `${entry.channel}:${entry.id}`)
    .with({ kind: 'raw' }, (entry) => entry.value)
    .exhaustive();
}
