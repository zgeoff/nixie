import { files } from '@heynixie/files';
import { defineFeature } from '@heynixie/kernel';
import type { HealthCheck, WriteTx } from '@heynixie/kernel';
import { sandboxes } from '@heynixie/sandboxes';
import { secrets } from '@heynixie/secrets';
import { threads } from '@heynixie/threads';
import { timers } from '@heynixie/timers';
import { z } from 'zod';
import { makeAccountCaller } from './accounts/make-account-caller.ts';
import { makeAccountNews } from './accounts/make-account-news.ts';
import { makePatientCaller } from './accounts/make-patient-caller.ts';
import { makeShortIDRead } from './accounts/make-short-id-read.ts';
import type { AccountMemory, NewsDesk } from './accounts/types.ts';
import { writeChangedSignIn } from './accounts/write-changed-sign-in.ts';
import { writeDueNews } from './accounts/write-due-news.ts';
import { writeSignedIn } from './accounts/write-signed-in.ts';
import { buildCalendarOperations } from './calendar/build-calendar-operations.ts';
import { buildCheckAccounts } from './checks/build-check-accounts.ts';
import { checkRetries } from './checks/check-retries.ts';
import {
  ACCOUNT_SUBJECT_TYPE,
  CLIENT_SUBJECT_TYPE,
  SIGN_IN_KINDS,
  SIGN_IN_TYPE,
} from './constants.ts';
import { buildDriveOperations } from './drive/build-drive-operations.ts';
import { formatMailMatch } from './gmail/arrivals/format-mail-match.ts';
import { MAIL_OFFERS, mailArrived } from './gmail/arrivals/mail-offers.ts';
import { readWaitCopies } from './gmail/arrivals/read-wait-copies.ts';
import { readWaitRefusal } from './gmail/arrivals/read-wait-refusal.ts';
import { buildGmailOperations } from './gmail/build-gmail-operations.ts';
import { buildPollMail } from './gmail/poll/build-poll-mail.ts';
import { mailProjection } from './gmail/state/mail-projection.ts';
import { buildDropOldCopies } from './items/build-drop-old-copies.ts';
import { buildConnect } from './operations/build-connect.ts';
import { buildForgetAccount } from './operations/build-forget-account.ts';
import { buildListAccounts } from './operations/build-list-accounts.ts';
import { buildReadSetup } from './operations/build-read-setup.ts';
import { buildRemoveClient } from './operations/build-remove-client.ts';
import { buildSetClient } from './operations/build-set-client.ts';
import { buildTurnAccount } from './operations/build-turn-account.ts';
import { GOOGLE_MIGRATIONS } from './schema/google-migrations.ts';
import { accountsProjection } from './state/accounts-projection.ts';
import { clientProjection } from './state/client-projection.ts';
import { itemsProjection } from './state/items-projection.ts';
import { readAccounts } from './state/read-accounts.ts';
import { readClient } from './state/read-client.ts';
import { buildReadStatus } from './status/build-read-status.ts';
import { makeStatusContext } from './status/make-status-context.ts';
import type { GoogleOptions, GoogleScope, GoogleTables } from './types.ts';

const timerPayload = z.object({ accountID: z.string().min(1) });

// Your Google accounts: the client you sign in with, each account, and the news of one that breaks.
export function createGoogle(options: GoogleOptions) {
  const memory: AccountMemory = {
    lastWorkedAtMs: new Map(),
    retries: new Map(),
    polls: new Map(),
    refused: new Map(),
    shortIDs: new Map(),
  };

  const readShortID = makeShortIDRead(options);
  const accountNews = makeAccountNews(options);
  const reader = options.reader;

  const html =
    reader === null
      ? null
      : sandboxes.disposable({
          name: 'html',
          image: reader.image,
          limits: reader.limits,
          network: 'none',
          slots: 1,
        });

  const desk: NewsDesk = {
    tell: async (tx, key, news) => {
      const copies =
        news.accountID === null ? [] : [{ type: ACCOUNT_SUBJECT_TYPE, id: news.accountID }];

      await kit.uses.messages.deliver(tx.wired, options.news.threadID, 'accountNews', {
        key,
        value: accountNews.value.parse(news),
        copies,
        wake: false,
      });
    },
    setTimer: async (tx, timer) => {
      await kit.uses.due.at(tx.wired, {
        key: timer.key,
        dueAtMs: timer.dueAtMs,
        payload: { accountID: timer.accountID },
        copies: [{ type: ACCOUNT_SUBJECT_TYPE, id: timer.accountID }],
      });
    },
    cancelTimer: async (tx, key) => {
      await kit.uses.due.cancel(tx.wired, key);
    },
  };

  const breakParts = { breakNoticeMs: options.breakNoticeMs, desk, memory };

  const kit = defineFeature<GoogleTables>()({
    name: 'google',
    subjects: {
      // You remove a client, which erases its secret.
      client: { shortIDPrefix: 'gcl', forget: 'never' },

      // google.forget-account ends the sign-in too.
      account: { shortIDPrefix: 'gac', forget: 'never' },
      message: { shortIDPrefix: 'gms', forget: 'plain' },
      thread: { shortIDPrefix: 'gth', forget: 'plain' },
      draft: { shortIDPrefix: 'gdr', forget: 'plain' },
      event: { shortIDPrefix: 'gev', forget: 'plain' },
      file: { shortIDPrefix: 'gfi', forget: 'plain' },
    },
    migrations: GOOGLE_MIGRATIONS,
    uses: {
      clients: secrets.use({ type: 'client' }),
      accounts: secrets.signIns.use<GoogleScope>({
        type: SIGN_IN_TYPE,
        onSignedIn: (tx, signedIn): Promise<void> =>
          writeSignedIn(tx, signedIn, { signIns: kit.uses.accounts, desk }),
        onFailed: (tx, failed): Promise<void> => writeSignInFailed(tx, failed.signIn),
        onChanged: (tx, changed): Promise<void> => writeChangedSignIn(tx, changed, breakParts),
      }),
      messages: threads.messages.use({ accountNews, mailArrived }),
      triggers: threads.triggers.offer<GoogleScope, typeof MAIL_OFFERS>({
        offers: MAIL_OFFERS,
        checkWait: (tx, asked) => readWaitRefusal(tx, asked.match, options.ownerName),
        readCopies: (tx, asked) => readWaitCopies(tx, asked.match),
        readMatchWords: (_tx, asked) => Promise.resolve(formatMailMatch(asked.match)),
      }),
      due: timers.use<GoogleScope>({
        onDue: (tx, due): Promise<void> =>
          writeDueNews(
            tx,
            { key: due.key, accountID: timerPayload.parse(due.payload).accountID },
            desk,
          ),
      }),
      files: files.use(),
      ...(html === null ? {} : { html }),
    },
  });

  const clients = kit.uses.clients;
  const signIns = kit.uses.accounts;
  const callAccount = makeAccountCaller({ signIns, memory });

  // Whoever uses a tool waits for it. A worker waits longer after a failure, by itself.
  const callForTool = makePatientCaller(callAccount, options.clock);

  const services = {
    ownerName: options.ownerName,
    readZone: options.readZone,
    callAccount: callForTool,
  };

  const mail = buildGmailOperations({
    options,
    callAccount: callForTool,
    files: kit.uses.files,
    triggers: kit.uses.triggers,
    html: reader === null || html === null ? null : { reader, sandboxes: html },
  });

  const gmail = {
    'google.mail-search': kit.operation(mail.search),
    'google.mail-read': kit.operation(mail.read),
    'google.mail-read-attachment': kit.operation(mail.readAttachment),
    'google.mail-label': kit.operation(mail.label),
    'google.mail-draft': kit.operation(mail.draft),
    'google.mail-send': kit.operation(mail.send),
    'google.mail-reply': kit.operation(mail.reply),
    'google.mail-send-draft': kit.operation(mail.sendDraft),
  };

  const feature = kit.feature({
    about: 'work in the Gmail, Google Calendar and Google Drive of {{ owner.name }}.',
    operations: {
      'google.read-setup': kit.operation(buildReadSetup(options)),
      'google.set-client': kit.operation(buildSetClient(clients, signIns)),
      'google.remove-client': kit.operation(buildRemoveClient(clients, signIns)),
      'google.connect': kit.operation(buildConnect(options, { clients, signIns })),
      'google.turn-off': kit.operation(buildTurnAccount('off', breakParts)),
      'google.turn-on': kit.operation(buildTurnAccount('on', breakParts)),
      'google.forget-account': kit.operation(buildForgetAccount(signIns, desk)),
      'google.list-accounts': kit.operation(
        buildListAccounts({
          signIns,
          readShortID,
          readLastWorkedAtMs: (accountID) => memory.lastWorkedAtMs.get(accountID) ?? null,
        }),
      ),
      'google.read-status': kit.operation(buildReadStatus(options)),
      ...gmail,
      ...buildCalendarOperations(services),
      ...buildDriveOperations({ ...services, files: kit.uses.files }),
    },
    projections: [
      kit.projection(clientProjection),
      kit.projection(accountsProjection),
      kit.projection(itemsProjection),
      kit.projection(mailProjection),
    ],
    workers: [
      kit.worker(
        buildPollMail({
          ...breakParts,
          callAccount,
          triggers: kit.uses.triggers,
          readShortID,
          everyMs: options.gmailPollIntervalMs,
        }),
      ),
      kit.worker(buildCheckAccounts({ ...breakParts, callAccount, readShortID })),
      kit.worker(buildDropOldCopies()),
    ],
  });

  const check: HealthCheck = {
    part: 'google',
    weight: 'dependency',
    check: () => Promise.resolve(checkRetries(memory)),
  };

  return {
    feature,

    // The addresses that are yours, for the list of places.
    readOwnPlaces: kit.readPort(async (tx) => {
      const accounts = await readAccounts(tx);

      return accounts.map((account) => ({ place: account.address, sinceSeq: account.sinceSeq }));
    }),

    // The accounts that are on, which a new task is held to.
    readAccounts: kit.readPort(async (tx) => {
      const accounts = await readAccounts(tx);

      return accounts
        .filter((account) => account.isOn)
        .map((account) => ({
          type: ACCOUNT_SUBJECT_TYPE,
          id: account.accountID,
          name: account.address,
          connectedAtMs: account.connectedAtMs,
        }));
    }),
    statusContext: makeStatusContext(options),
    check,
  };
}

async function writeSignInFailed(tx: WriteTx<GoogleScope>, signIn: string): Promise<void> {
  const client = await readClient(tx);

  if (client !== null) {
    await tx.append({
      kind: SIGN_IN_KINDS.failed,
      subject: { type: CLIENT_SUBJECT_TYPE, id: client.subjectID },
      clear: { signIn },
    });
  }
}
