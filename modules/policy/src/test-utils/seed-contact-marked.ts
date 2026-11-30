import type { Definitions, Log } from '@heynixie/log/records';
import { writeRecords } from '@heynixie/log/records';
import { contactMarkedKnownCodec } from '../contact/contact-marked-known-codec';
import { contactUnmarkedCodec } from '../contact/contact-unmarked-codec';

export interface ContactSeedContext {
  readonly log: Log;
  readonly definitions: () => Definitions;
}

// A contact record of a release before the places directory. The directory still folds them, and
// nothing writes one now, so a test seeds one to see an old log read as places.
export interface ContactSeed {
  readonly destination: string;
  readonly name: string | null;
}

export async function seedContactMarked(
  context: ContactSeedContext,
  contact: ContactSeed,
): Promise<string> {
  const contactID = crypto.randomUUID();

  await writeRecords(context.log, [
    {
      kind: contactMarkedKnownCodec.kind,
      definitions: context.definitions(),
      payload: contactMarkedKnownCodec.encode({ contactID }),
      erasable: { name: contact.name, destination: contact.destination },
    },
  ]);

  return contactID;
}

export async function seedContactUnmarked(
  context: ContactSeedContext,
  contactID: string,
): Promise<void> {
  await writeRecords(context.log, [
    {
      kind: contactUnmarkedCodec.kind,
      definitions: context.definitions(),
      payload: contactUnmarkedCodec.encode({ contactID }),
    },
  ]);
}
