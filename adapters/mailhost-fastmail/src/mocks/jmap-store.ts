type MockMailbox = 'inbox' | 'junk' | 'drafts' | 'sent';

interface MockEmail {
  readonly id: string;
  readonly blobId: string;
  readonly raw: Uint8Array;
  readonly receivedAt: string;
  readonly createdState: number;

  // the state of the latest change to the email
  changedState: number;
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
const submissions: string[] = [];

const blobs = new Map<string, Uint8Array>();

const assistantIdentity = { id: 'identity-1', email: 'assistant@nixie.example.org' };

const hooks: {
  // the status that the next requests get in place of an answer, one each in order
  failFirst: MockFailure[];

  // a JMAP method error that the method answers with, by method name
  methodErrors: Map<string, string>;

  // the arguments that a method answers with in place of its own answer, by method name
  rawAnswers: Map<string, Record<string, unknown>>;

  // a server that writes the token it was given into every error it answers
  isEchoingToken: boolean;

  // the requests that reached the mock
  requests: { path: string; method: string; authorization: string }[];

  // the most ids that a query answers with, as a server that cuts the limit down does
  queryLimit: number | null;

  // the most ids that a changes answer holds, as a server that cuts maxChanges down does
  changesLimit: number | null;

  // the state of the session that every method answer reports
  sessionState: string;

  // the identities of the account
  identities: { id: string; email: string }[];

  // what the next method answer names in place of its own method and call ID
  mismatch: { method?: string; callID?: string } | null;

  // the API URL that the session names in place of the mock's own
  sessionAPIURL: string | null;

  // the download URL that the session names in place of the mock's own
  sessionDownloadURL: string | null;

  // the upload URL that the session names in place of the mock's own
  sessionUploadURL: string | null;
} = {
  failFirst: [],
  methodErrors: new Map(),
  rawAnswers: new Map(),
  isEchoingToken: false,
  requests: [],
  queryLimit: null,
  changesLimit: null,
  sessionState: 'session-1',
  identities: [assistantIdentity],
  mismatch: null,
  sessionAPIURL: null,
  sessionDownloadURL: null,
  sessionUploadURL: null,
};

let state = 0;
let forgottenBefore = 0;
let nextID = 1;
let validToken = 'fm-token-a';

// A fake of Fastmail's JMAP API for one account: a session, the Mailbox, Email, Identity and
// EmailSubmission methods that the adapter calls, and the blob upload and download.
export const jmapStore = {
  mailboxIDs,
  hooks,
  assistantIdentity,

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
      changedState: state,
      mailbox,
    };

    nextID += 1;

    emails.push(email);
    blobs.set(email.blobId, bytes);

    return email;
  },

  // moves a mail to another mailbox, a change that Email/changes reports as an update
  move: (email: MockEmail, mailbox: MockMailbox): void => {
    state += 1;
    email.changedState = state;
    email.mailbox = mailbox;
  },

  // removes a mail from the account
  destroy: (email: MockEmail): void => {
    state += 1;

    emails.splice(emails.indexOf(email), 1);
  },
  readEmails: (): readonly MockEmail[] => emails,
  readSubmissions: (): readonly string[] => submissions,
  writeSubmission: (emailID: string): void => {
    submissions.push(emailID);
  },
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
    submissions.length = 0;

    blobs.clear();

    hooks.failFirst = [];

    hooks.methodErrors = new Map();
    hooks.rawAnswers = new Map();

    hooks.isEchoingToken = false;
    hooks.requests = [];
    hooks.queryLimit = null;
    hooks.changesLimit = null;
    hooks.sessionState = 'session-1';
    hooks.identities = [assistantIdentity];
    hooks.mismatch = null;
    hooks.sessionAPIURL = null;
    hooks.sessionDownloadURL = null;
    hooks.sessionUploadURL = null;
    state = 0;
    nextID = 1;
    forgottenBefore = 0;
    validToken = 'fm-token-a';
  },
};
