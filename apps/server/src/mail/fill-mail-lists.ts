import { mailWakeSource } from '@heynixie/mail';
import { wakeMailSources } from '@heynixie/triggers/wake';

interface MailListsConfig {
  readonly mail?: unknown;
}

// Fills the list of own mailboxes that the wake rules accept, and empties it when mail is off. It
// runs before any part starts, because the log's projections read the list from the first record.
export function fillMailLists(config: MailListsConfig): void {
  const sources = config.mail === undefined ? [] : [mailWakeSource];

  wakeMailSources.set(sources);
}
