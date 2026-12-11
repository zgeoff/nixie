import { tmpdir } from 'node:os';
import { webFetchConfigSchema } from '@heynixie/connectors/web';
import {
  createCredentialStore,
  createOwnValueSet,
  createResolver,
  deriveFingerprintKey,
} from '@heynixie/credentials';
import type { SecretsFile } from '@heynixie/credentials';
import { resolveHostAddresses } from '@heynixie/egress/address';
import type { HostCursor, MailHost } from '@heynixie/mail';
import { mailConfigSchema } from '@heynixie/mail';
import { createServerMail } from '@heynixie/server';
import { wakeRulesConfigSchema } from '@heynixie/triggers/wake';
import invariant from 'tiny-invariant';
import { buildCheckMail } from './build-check-mail';
import { hasMessageID } from './has-message-id';

export interface MailboxRoundTripOptions {
  readonly address: string;
  readonly token: string;
  readonly inboxWaitMs: number;
  readonly pollIntervalMs: number;
}

export interface MailboxRoundTrip {
  readonly address: string;
  readonly subject: string;
  readonly messageID: string;
  readonly sentAt: string;
  readonly sentHostMessageID: string;
  readonly receivedAt: string;
  readonly receivedAfterMs: number;
}

// Sends one check mail from the mailbox to itself through nixie's own Fastmail host and credential
// store, as the server wires them, then finds it in Sent and waits for it in the inbox. Each stage
// that fails throws an error that names the stage and the host's reason.
export async function runMailboxRoundTrip(
  options: MailboxRoundTripOptions,
): Promise<MailboxRoundTrip> {
  const host = await createMailboxHost(options.address, options.token);
  const cursor = await host.begin();

  const sentAtMs = Date.now();
  const mail = buildCheckMail(options.address, crypto.randomUUID().slice(0, 8), sentAtMs);

  const sent = await host
    .send({ raw: new TextEncoder().encode(mail.raw) })
    .catch((error: unknown) => {
      throw new Error(`the send failed: ${toReason(error)}`);
    });

  const inSent = await host.readSentTexts(mail.messageID);

  if (inSent === null) {
    throw new Error(
      `Fastmail took the send as ${sent.hostMessageID}, but Sent holds no mail with its Message-ID`,
    );
  }

  const receivedAtMs = await waitForInbox(host, cursor, mail.messageID, options);

  return {
    address: options.address,
    subject: mail.subject,
    messageID: mail.messageID,
    sentAt: new Date(sentAtMs).toISOString(),
    sentHostMessageID: sent.hostMessageID,
    receivedAt: new Date(receivedAtMs).toISOString(),
    receivedAfterMs: receivedAtMs - sentAtMs,
  };
}

async function createMailboxHost(address: string, token: string): Promise<MailHost> {
  const file: SecretsFile = {
    deployment_key: Buffer.alloc(32).toString('base64'),
    model_credentials: {},
    connector_credentials: { fastmail: token },
    settings: {},
  };

  const keyBytes = crypto.getRandomValues(Buffer.alloc(32));

  const store = createCredentialStore({
    secrets: {
      readFileValue: (ref) => file[ref.group][ref.name] ?? '',
      fingerprintKey: await deriveFingerprintKey(keyBytes),
      ownValues: createOwnValueSet(),
    },
    resolveHost: resolveHostAddresses,
    denied: [],
  });

  const server = createServerMail({
    config: {
      mail: mailConfigSchema.parse({
        address,
        host: 'fastmail',
        credential: 'deployment:fastmail',
      }),
      wake_rules: wakeRulesConfigSchema.parse({}),
      web_fetch: webFetchConfigSchema.parse({}),
    },
    now: Date.now,
    credentials: { resolveCredential: createResolver(file), store },
    dataDir: tmpdir(),
  });

  invariant(server !== null, 'the config sets a mail section');

  return server.host;
}

function toReason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Reads the inbox from the cursor taken before the send until the check mail arrives, and answers
// the time it was seen.
async function waitForInbox(
  host: MailHost,
  start: HostCursor,
  messageID: string,
  options: MailboxRoundTripOptions,
): Promise<number> {
  const deadlineMs = Date.now() + options.inboxWaitMs;
  let cursor = start;
  let lastRead = 'no read yet';

  while (Date.now() < deadlineMs) {
    const changes = await host.readChanges(cursor);

    if (changes.kind === 'failed') {
      lastRead = `failed: ${changes.reason}`;
    } else {
      cursor = changes.cursor;
      lastRead = `${changes.kind}, ${String(changes.mails.length)} mail(s), none the check`;

      if (changes.mails.some((found) => hasMessageID(found.raw, messageID))) {
        return Date.now();
      }
    }

    await Bun.sleep(options.pollIntervalMs);
  }

  throw new Error(
    `the check mail did not reach the inbox within ${String(options.inboxWaitMs / 1000)} s; the last read was ${lastRead}`,
  );
}
