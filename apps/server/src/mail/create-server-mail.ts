import { join } from 'node:path';
import type { CredentialAccess } from '@heynixie/credentials';
import type { MailConfig, MailHost, MailSettings } from '@heynixie/mail';
import { buildMailSettings } from '@heynixie/mail';
import type { MemoryMailHost } from '@heynixie/mail/memory-host';
import { createFileMemoryMailHost } from '@heynixie/mail/memory-host';
import { buildFastmailMailHost, fastmailAPI } from '@heynixie/mailhost-fastmail';
import invariant from 'tiny-invariant';
import type { DeploymentConfig } from '../deployment/deployment-config-schema';

export interface ServerMailOptions {
  readonly config: Pick<DeploymentConfig, 'mail' | 'wake_rules' | 'web_fetch'>;
  readonly now: () => number;

  // the credential store, which adds the Fastmail token on the host
  readonly credentials: CredentialAccess;

  // the folder that the test build's host keeps its mail in, so a restart keeps it
  readonly dataDir: string;
}

export interface ServerMail {
  readonly host: MailHost;
  readonly settings: MailSettings;

  // the in-memory host that a test build serves, which a harness operation puts mail in; null for a
  // real host
  readonly memory: MemoryMailHost | null;
}

// The assistant's own mailbox, or null when the config sets no `mail` section, which starts nixie
// with no mailbox. The `fastmail` host reads Fastmail through the credential store. The host in
// memory is the default, and only a test build serves it.
export function createServerMail(options: ServerMailOptions): ServerMail | null {
  const mail = options.config.mail;

  if (mail === undefined) {
    return null;
  }

  const settings = buildMailSettings(
    mail,
    options.config.wake_rules,
    options.config.web_fetch.linkPathChars,
    options.config.web_fetch.limits.textBytes,
  );

  if (mail.host === 'fastmail') {
    return { host: createFastmailHost(mail, options.credentials), memory: null, settings };
  }

  if (!NIXIE_TEST_BUILD) {
    throw new Error(
      'the mail section sets no real host: set mail.host to fastmail, because only a test build serves the host in memory',
    );
  }

  const memory = createFileMemoryMailHost({
    address: mail.address,
    now: options.now,
    stateFile: join(options.dataDir, 'test-mail-host.json'),
  });

  return { host: memory, memory, settings };
}

function createFastmailHost(mail: MailConfig, credentials: CredentialAccess): MailHost {
  const ref = credentials.resolveCredential({
    class: 'connector',
    reference: mail.credential ?? '',
    configKey: 'mail.credential',
  });

  invariant(ref !== null, 'the resolver stops at a missing connector entry');

  const sessionURL = mail.session_url ?? fastmailAPI.sessionURL;

  const sessionOrigin = new URL(sessionURL).origin;
  const fastmailSessionOrigin = new URL(fastmailAPI.sessionURL).origin;

  if (sessionOrigin !== fastmailSessionOrigin) {
    throw new Error(
      `mail.session_url names ${sessionOrigin}, which is not Fastmail's session origin, so nixie would send the token to it: leave mail.session_url unset or point it at ${fastmailSessionOrigin}`,
    );
  }

  const origins = fastmailAPI.origins;

  const binding = credentials.store.register(ref, {
    kind: 'static',
    label: fastmailAPI.label,
    origins,
    hostSuffixes: fastmailAPI.hostSuffixes,
  });

  return buildFastmailMailHost({
    fetch: credentials.store.fetcher(binding, origins),
    sessionURL,
    address: mail.address,
  });
}
