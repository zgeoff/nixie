import type { ActionID, FeatureNetwork, SealedSecret } from '@heynixie/kernel';
import type { SecretHandle, Sites } from '@heynixie/secrets';

export interface TextsOptions {
  readonly provider: TextProvider;

  // How often nixie asks the provider for new texts.
  readonly pollIntervalMs: number;
}

// The one way to the phone provider, which an adapter for each provider implements.
export interface TextProvider {
  // The one place its requests go, such as https://api.phone.example.
  readonly origin: string;
  readonly forms: { readonly accountID: IDForm; readonly keyID: IDForm };

  // Where the key's secret may go, and how a request carries it.
  readonly placeKey: (account: ProviderAccount) => Sites;

  // Throws SendRefusedError for a text that the provider refused, and any other error when nobody can
  // tell whether it went.
  readonly sendText: (out: Outside, text: OutgoingText) => Promise<{ readonly providerID: string }>;

  // The texts to the same number with the same words that the provider may have made since then, by
  // its own clock, one that it still queues among them.
  readonly readSentTexts: (
    out: Outside,
    text: OutgoingText,
    sinceMs: number,
  ) => Promise<readonly SentText[]>;

  // Every text that came to the number at or after then, oldest first, over every page.
  readonly listArrived: (out: Outside, query: ArrivedQuery) => Promise<readonly ArrivedText[]>;
}

interface ArrivedQuery {
  readonly number: string;
  readonly sinceMs: number;
}

// How the provider writes an ID. A secret pasted in the ID's place doesn't fit it, so it never
// reaches the log.
interface IDForm {
  readonly pattern: RegExp;
  readonly hint: string;
}

interface ProviderAccount {
  readonly accountID: string;
  readonly keyID: string;
}

interface Outside {
  readonly network: Pick<FeatureNetwork, 'fetch'>;
  readonly signal: AbortSignal;
  readonly secret: SealedSecret;
  readonly accountID: string;
}

export interface OutgoingText {
  readonly from: string;
  readonly to: string;
  readonly body: string;
}

export interface SentText {
  readonly providerID: string;

  // A provider's clock may count whole seconds, so the text can be up to a second newer.
  readonly createdAtMs: number;
}

export interface ArrivedText {
  readonly providerID: string;

  // The sender's number, or the name that the sender chose.
  readonly from: string;
  readonly body: string;

  // The start of the time that the provider stamped it with, and how long that time is, such as 1000
  // for a clock that counts whole seconds.
  readonly receivedAtMs: number;
  readonly precisionMs: number;
}

export type ProviderKeys = Pick<SecretHandle, 'put' | 'remove' | 'seal'>;

// State.

interface NumberTable {
  number_id: string;

  // The event that holds the number and the account.
  event_id: string;
  secret_ref: string;

  // The action that last connected it, which stands in for your answer when the poll goes out.
  connected_by: string;

  // The seq of the event that first connected it.
  since_seq: number;

  // No text from before this is read.
  starts_at_ms: number;

  // The newest text that a poll has read.
  place_ms: number;
}

interface TextsTable {
  text_id: string;
  seq: number;
  direction: 'in' | 'out';

  // null for a sent text that you said went, which nobody could look up.
  provider_id: string | null;
  at_ms: number;

  // The connected number that it came to, or null for a sent or an imported one.
  number_id: string | null;

  // The event that holds the words, or null once they are forgotten.
  event_id: string | null;
}

// A send that began and that nobody has settled.
interface OpenSendsTable {
  send_id: string;
  action_id: string;

  // A keyed digest of the number and the words.
  digest: string;
}

export interface TextsTables {
  texts_number: NumberTable;
  texts_open_sends: OpenSendsTable;
  texts_texts: TextsTable;
}

export type TextRow = Readonly<TextsTable>;

export interface TextsScope {
  readonly name: 'texts';
  readonly tables: TextsTables;
  readonly subjects: 'texts.text' | 'texts.number' | 'texts.send';
}

// The number that is connected now, with its account.
export interface ConnectedNumber {
  readonly numberID: string;
  readonly number: string;
  readonly accountID: string;
  readonly secretRef: string;
  readonly connectedBy: ActionID;
  readonly sinceSeq: number;
  readonly startsAtMs: number;
  readonly placeMs: number;
}

// What the event of an arrived text holds, the words sealed.
export interface TextArrivedClear {
  readonly providerID: string;
  readonly receivedAtMs: number;

  // The connected number that it came to, or null for an imported one.
  readonly numberID: string | null;
}

export interface TextArrivedPayload {
  readonly from: string;
  readonly body: string;
}
