import type { Contact } from '@heynixie/kernel';
import type { WidgetManifest } from './constants.ts';
import { pickSourceWithin } from './pick-source-within.ts';

// Each site that the page of a widget fetches from, once.
export function listContacts(manifests: readonly Pick<WidgetManifest, 'sources'>[]): Contact[] {
  const contacts = new Map<string, Contact>();

  for (const source of manifests.flatMap((manifest) => manifest.sources ?? [])) {
    const url = new URL(source.url);

    const within = pickSourceWithin(url, source.within);
    const contact = within === undefined ? url.origin : { origin: url.origin, within };

    contacts.set(JSON.stringify([url.origin, within]), contact);
  }

  return [...contacts.values()];
}
