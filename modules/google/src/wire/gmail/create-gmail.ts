import { z } from 'zod';
import type { CallAccount, CallContext } from '../../accounts/make-account-caller.ts';
import { GMAIL_ORIGIN } from '../../constants.ts';
import type { GoogleRequest } from '../call-google.ts';
import { GoogleAnswerError } from '../google-answer-error.ts';
import { makeAskGoogle } from '../make-ask-google.ts';
import { parseGmailMessage } from './parse-gmail-message.ts';
import type { GmailMessage } from './parse-gmail-message.ts';

interface ListedPage {
  readonly ids: readonly string[];

  // The token of the page after it, or null for the last.
  readonly next: string | null;
}

interface ListAsk {
  readonly query: string;
  readonly labelID?: string;
  readonly limit: number;
  readonly pageToken?: string | undefined;

  // Lists the mail in spam and in the trash too.
  readonly isWhole?: true;
}

interface OutgoingRaw {
  readonly raw: Uint8Array;

  // The thread that it joins, by Gmail's ID, or null for one of its own.
  readonly threadID: string | null;
}

export interface SentRef {
  readonly googleID: string;
  readonly threadGoogleID: string;
}

export interface GmailDraft {
  readonly message: GmailMessage;
  readonly raw: Uint8Array;
}

interface GmailLabel {
  readonly id: string;
  readonly name: string;
}

// Gmail's own IDs of the labels.
interface LabelChange {
  readonly add: readonly string[];
  readonly remove: readonly string[];
}

interface AddedPage extends ListedPage {
  readonly place: string;
}

// The Gmail of one account, whose requests leave with its sign-in. Each method throws a
// GoogleAnswerError when Google refuses.
export interface Gmail {
  readonly readList: (ask: ListAsk) => Promise<ListedPage>;

  // metadata gives the headers alone that nixie reads of a mail.
  readonly readMessage: (id: string, format: 'full' | 'metadata') => Promise<GmailMessage>;
  readonly readAttachment: (messageID: string, attachmentID: string) => Promise<Uint8Array>;

  // The headers of each message in the thread.
  readonly readThread: (id: string) => Promise<readonly GmailMessage[]>;

  readonly readLabels: () => Promise<readonly GmailLabel[]>;
  readonly createLabel: (name: string) => Promise<string>;
  readonly writeThreadLabels: (threadID: string, change: LabelChange) => Promise<void>;
  readonly readDraft: (id: string) => Promise<GmailDraft>;
  readonly readDraftIDs: (query: string) => Promise<readonly string[]>;
  readonly createDraft: (draft: OutgoingRaw) => Promise<string>;
  readonly removeDraft: (id: string) => Promise<void>;
  readonly writeMail: (mail: OutgoingRaw) => Promise<SentRef>;

  // The newest place in the history of the mailbox.
  readonly readPlace: () => Promise<string>;

  // A page of the messages that came since a place, with the newest place.
  readonly readAdded: (place: string, pageToken: string | undefined) => Promise<AddedPage>;
}

const USERS = `${GMAIL_ORIGIN}/gmail/v1/users/me`;

// The largest message that Gmail takes in, as base64 in JSON.
const MOST_BYTES = 70 * 1024 * 1024;

// A stranger's mail can hold any number of other headers, which nixie leaves at Gmail.
const HEADERS_ALONE = {
  format: 'metadata',
  metadataHeaders: [
    'From',
    'Reply-To',
    'To',
    'Cc',
    'Subject',
    'Message-ID',
    'X-Google-Original-Message-ID',
    'In-Reply-To',
    'References',
  ],
};

const idSchema = z.object({ id: z.string().min(1) });

const listSchema = z.object({
  messages: z.array(idSchema).optional(),
  nextPageToken: z.string().optional(),
});

const attachmentSchema = z.object({ data: z.string() });
const threadSchema = z.object({ messages: z.array(z.unknown()) });
const labelSchema = z.object({ id: z.string(), name: z.string() });

const labelsSchema = z.object({
  labels: z.array(labelSchema),
});

const draftSchema = z.object({ message: z.unknown() });
const draftsSchema = z.object({ drafts: z.array(idSchema).optional() });
const sentSchema = z.object({ id: z.string().min(1), threadId: z.string().min(1) });

// Gmail counts a place in a whole number that JSON can't hold.
const placeSchema = z.string().regex(/^\d{1,20}$/u);
const profileSchema = z.object({ historyId: placeSchema });
const addedSchema = z.object({ message: idSchema });
const changeSchema = z.object({ messagesAdded: z.array(addedSchema).optional() });

const historySchema = z.object({
  history: z.array(changeSchema).optional(),
  historyId: placeSchema,
  nextPageToken: z.string().optional(),
});

export function createGmail(
  callAccount: CallAccount,
  context: CallContext,
  accountID: string,
): Gmail {
  const askGoogle = makeAskGoogle(callAccount, context, accountID);

  const ask = async (path: string, request: Omit<GoogleRequest, 'url'> = {}): Promise<unknown> => {
    const reply = await askGoogle({ ...request, url: `${USERS}/${path}` });

    if (reply.kind === 'refused') {
      throw new GoogleAnswerError(reply);
    }

    return reply.body;
  };

  return {
    readList: async (asked) => {
      const body = await ask('messages', {
        query: {
          ...toSearch(asked.query),
          maxResults: String(asked.limit),
          ...(asked.labelID === undefined ? {} : { labelIds: asked.labelID }),
          ...(asked.isWhole === undefined ? {} : { includeSpamTrash: 'true' }),
          ...(asked.pageToken === undefined ? {} : { pageToken: asked.pageToken }),
        },
      });

      const list = listSchema.parse(body);

      return {
        ids: (list.messages ?? []).map((message) => message.id),
        next: list.nextPageToken ?? null,
      };
    },
    readMessage: async (id, format) => {
      const body = await ask(`messages/${encodeURIComponent(id)}`, {
        query: format === 'full' ? { format } : HEADERS_ALONE,
      });

      return parseGmailMessage(body);
    },
    readAttachment: async (messageID, attachmentID) => {
      const body = await ask(
        `messages/${encodeURIComponent(messageID)}/attachments/${encodeURIComponent(attachmentID)}`,
        { maxBytes: MOST_BYTES },
      );

      return new Uint8Array(Buffer.from(attachmentSchema.parse(body).data, 'base64url'));
    },
    readThread: async (id) => {
      const body = await ask(`threads/${encodeURIComponent(id)}`, {
        query: HEADERS_ALONE,
      });

      return threadSchema.parse(body).messages.map((message) => parseGmailMessage(message));
    },
    readLabels: async () => {
      const body = await ask('labels');

      return labelsSchema.parse(body).labels;
    },
    createLabel: async (name) => {
      const body = await ask('labels', {
        method: 'POST',
        json: { name, labelListVisibility: 'labelShow', messageListVisibility: 'show' },
      });

      return idSchema.parse(body).id;
    },
    writeThreadLabels: async (threadID, change) => {
      await ask(`threads/${encodeURIComponent(threadID)}/modify`, {
        method: 'POST',
        json: { addLabelIds: change.add, removeLabelIds: change.remove },
      });
    },
    readDraft: async (id) => {
      const body = await ask(`drafts/${encodeURIComponent(id)}`, {
        query: { format: 'raw' },
        maxBytes: MOST_BYTES,
      });

      const message = parseGmailMessage(draftSchema.parse(body).message);

      if (message.raw === null) {
        throw new Error('Gmail answered with a draft that has no words');
      }

      return { message, raw: message.raw };
    },
    readDraftIDs: async (query) => {
      const body = await ask('drafts', { query: toSearch(query) });

      return (draftsSchema.parse(body).drafts ?? []).map((draft) => draft.id);
    },
    createDraft: async (draft) => {
      const body = await ask('drafts', { method: 'POST', json: { message: toOutgoing(draft) } });

      return idSchema.parse(body).id;
    },
    removeDraft: async (id) => {
      await ask(`drafts/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },
    writeMail: async (mail) => {
      const body = await ask('messages/send', { method: 'POST', json: toOutgoing(mail) });

      const sent = sentSchema.parse(body);

      return { googleID: sent.id, threadGoogleID: sent.threadId };
    },
    readPlace: async () => {
      const body = await ask('profile');

      return profileSchema.parse(body).historyId;
    },
    readAdded: async (place, pageToken) => {
      const body = await ask('history', {
        query: {
          startHistoryId: place,
          historyTypes: 'messageAdded',
          maxResults: '500',
          ...(pageToken === undefined ? {} : { pageToken }),
        },
      });

      const page = historySchema.parse(body);
      const added = (page.history ?? []).flatMap((one) => one.messagesAdded ?? []);

      return {
        ids: added.map((one) => one.message.id),
        next: page.nextPageToken ?? null,
        place: page.historyId,
      };
    },
  };
}

// Gmail names the search q.
function toSearch(query: string): Record<string, string> {
  return Object.fromEntries([['q', query]]);
}

function toOutgoing(mail: OutgoingRaw): object {
  return {
    raw: Buffer.from(mail.raw).toString('base64url'),
    ...(mail.threadID === null ? {} : { threadId: mail.threadID }),
  };
}
