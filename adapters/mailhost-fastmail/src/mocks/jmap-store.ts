type MockMailbox = 'inbox' | 'junk' | 'drafts' | 'sent';

interface MockEmail {
  readonly id: string;
  readonly blobId: string;
  readonly raw: Uint8Array;
  readonly receivedAt: string;
  readonly createdState: number;
  mailbox: MockMailbox;
}

interface MockFailure {
  readonly status: number;
  readonly retryAfterSeconds?: number;
}

const mailboxIDs: Record<MockMailbox, string> = {
  inbox: 'mb-inbox',
  junk: 'mb-junk',
  drafts: 'mb-drafts',
  sent: 'mb-sent',
};

const emails: MockEmail[] = [];

const blobs = new Map<string, Uint8Array>();

const hooks: {
  // the status that the next requests get in place of an answer, one each in order
  failFirst: MockFailure[];

  // a JMAP method error that the method answers with, by method name
  methodErrors: Map<string, string>;

  // a server that writes the token it was given into every error it answers
  isEchoingToken: boolean;

  // the requests that reached the mock
  requests: { path: string; method: string; authorization: string }[];
} = { failFirst: [], methodErrors: new Map(), isEchoingToken: false, requests: [] };

let state = 0;
let forgottenBefore = 0;
let nextID = 1;
let validToken = 'fm-token-a';

// A fake of Fastmail's JMAP API for one account: a session, the Mailbox, Email, Identity and
// EmailSubmission methods that the adapter calls, and the blob upload and download.
export const jmapStore = {
  mailboxIDs,
  hooks,

  // the token that the mock accepts
  readToken: (): string => validToken,
  writeToken: (token: string): void => {
    validToken = token;
  },

  // puts a mail in a mailbox of the account, as the host's delivery does
  deliver: (raw: string, receivedAt: string, mailbox: MockMailbox = 'inbox'): MockEmail => {
    state += 1;

    const id = `email-${String(nextID)}`;

    const bytes = new TextEncoder().encode(raw);

    const email: MockEmail = {
      id,
      blobId: `blob-${String(nextID)}`,
      raw: bytes,
      receivedAt,
      createdState: state,
      mailbox,
    };

    nextID += 1;

    emails.push(email);
    blobs.set(email.blobId, bytes);

    return email;
  },
  readEmails: (): readonly MockEmail[] => emails,
  readSent: (): readonly string[] =>
    emails
      .filter((email) => email.mailbox === 'sent')
      .map((email) => new TextDecoder().decode(email.raw)),
  readState: (): string => `s${String(state)}`,
  readBlob: (blobID: string): Uint8Array | undefined => blobs.get(blobID),
  writeBlob: (bytes: Uint8Array): string => {
    const blobID = `upload-${String(nextID)}`;

    nextID += 1;

    blobs.set(blobID, bytes);

    return blobID;
  },

  // moves the state on with no mail, as a change that the adapter ignores
  advance: (): void => {
    state += 1;
  },

  // Fastmail forgets the changes since a state: the next Email/changes since it cannot be answered
  forgetStatesBefore: (floor: number): void => {
    forgottenBefore = floor;
  },
  readForgottenBefore: (): number => forgottenBefore,

  reset: (): void => {
    emails.length = 0;

    blobs.clear();

    hooks.failFirst = [];

    hooks.methodErrors = new Map();

    hooks.isEchoingToken = false;
    hooks.requests = [];
    state = 0;
    nextID = 1;
    forgottenBefore = 0;
    validToken = 'fm-token-a';
  },
};
