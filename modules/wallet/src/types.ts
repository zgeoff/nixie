import type { Files } from '@heynixie/files';
import type {
  Actor,
  ApplyTx,
  AttemptContext,
  FeatureKit,
  FeatureNetwork,
  ReadTx,
  SealedSecret,
  SubjectRef,
  WiredReadPort,
  WriteTx,
} from '@heynixie/kernel';
import type { FillReport, FillRequest } from '@heynixie/secrets';

// State. No row and no event holds a part of a card.

type PurchaseStatus = 'not-charged' | 'paid' | 'unconfirmed';

type Repeats = 'monthly' | 'yearly';

// What let a payment through: a rule, or your answer on its card.
export type AllowedBy = 'approval' | 'rule';

interface PurchasesTable {
  purchase_id: string;

  // Names the purchase on the card of an equal payment.
  short_id: string | null;

  // the action that paid, and the thread that it worked for
  action_id: string;
  thread_id: string | null;
  item_id: string;
  purchased_at_ms: number;

  // millionths of the page's currency: what the assistant declared, and the total on the page
  amount_micros: number;
  currency: string;
  page_total_micros: number | null;

  // millionths of a dollar, or null when nixie knew no rate
  charged_micros: number | null;

  // what one unit cost in dollars, and the day it did, or null for a page in dollars
  rate_dollars: string | null;
  rate_date: string | null;
  shop: string;
  card_id: string;
  status: PurchaseStatus;
  allowed_by: AllowedBy;
  repeats: Repeats | null;
  cancelled_at_ms: number | null;

  // where the purchase stands in the log
  seq: number;
}

interface ItemsTable {
  item_id: string;

  // the event that seals it
  event_id: string;
}

interface StartedTable {
  purchase_id: string;
  allowed_by: AllowedBy;
  started_at_ms: number;
}

interface RatesTable {
  currency: string;
  dollars: string;
  date: string;
  subject_id: string;
  read_at_ms: number;
}

export interface WalletTables {
  readonly wallet_purchases: PurchasesTable;
  readonly wallet_items: ItemsTable;
  readonly wallet_started: StartedTable;
  readonly wallet_rates: RatesTable;
}

export type PurchaseRow = Readonly<PurchasesTable>;

export interface WalletScope {
  readonly name: 'wallet';
  readonly tables: WalletTables;
  readonly subjects: 'wallet.item' | 'wallet.purchase' | 'wallet.rates';
}

export type WalletKit = Pick<FeatureKit<WalletScope>, 'operation'>;

export type WalletReadTx = ReadTx<WalletScope>;

export type WalletWriteTx = WriteTx<WalletScope>;

export type WalletApplyTx<Intent> = ApplyTx<WalletScope, Intent>;

export type WalletAttempt = AttemptContext<WalletScope>;

// The browser, as the distribution gives it.

export interface CheckoutField {
  readonly control: string;

  // such as card-number, or null for one that takes nothing
  readonly role: string | null;
  readonly origin: string;

  // 0 in the page, and 1 in a frame directly in it
  readonly depth: number;

  // the origin that its form sends to
  readonly postsTo: string | null;
  readonly skipped: string | null;
}

export interface CheckoutTotal {
  // the control that shows it, with the text that it shows
  readonly control: string;
  readonly text: string;

  // a plain decimal, such as 1234.50
  readonly amount: string;

  // an ISO code, or null for a bare $
  readonly currency: string | null;
}

interface CheckoutControl {
  readonly control: string;

  // Its middle on the picture, from 0 to 1 across and down, or null out of view.
  readonly point: { readonly x: number; readonly y: number } | null;
}

// A page as the assistant last read it.
export interface CheckoutView {
  // names the tab for a fill
  readonly tab: string;

  // such as https://shop.example
  readonly origin: string;
  readonly host: string;
  readonly desktop: SubjectRef;
  readonly picture: SubjectRef | null;
  readonly controls: readonly CheckoutControl[];
  readonly fields: readonly CheckoutField[];
  readonly total: CheckoutTotal | null;
}

// Where the page went after pay was pressed.
export interface Landing {
  readonly origin: string;
  readonly hasMoved: boolean;
  readonly hasCardField: boolean;
  readonly bankCheck: 'none' | 'passed' | 'timeout';
  readonly text?: string;
}

interface LandingAsked {
  readonly receiptOrigin: string;

  // The approved frames, which are no bank's check.
  readonly paymentOrigins: readonly string[];
  readonly signal: AbortSignal;
}

export interface Checkout<View extends CheckoutView> {
  // The subject type of a view, whose short IDs the assistant gives.
  readonly viewType: string;
  readonly readView: WiredReadPort<[viewID: string], View | null>;

  // Secrets checks the page before it opens a value, and the browser types it.
  readonly fill: (
    request: FillRequest,
    view: View,
    finish: (report: FillReport) => Promise<FillReport>,
  ) => Promise<FillReport>;
  readonly readLanding: (view: View, asked: LandingAsked) => Promise<Landing>;
  readonly readPageCopy: (view: View, signal: AbortSignal) => Promise<Uint8Array>;
}

// The cards, as the distribution gives them.

export interface Card {
  readonly entry: SubjectRef;
  readonly group: SubjectRef;
  readonly label: string;
  readonly version: number;
  readonly isLocked: boolean;

  // names its one secret, and opens nothing
  readonly refs: readonly string[];
}

// The parts of a card's one secret, each still closed.
interface CardSecrets {
  readonly number: SealedSecret;
  readonly expiry: SealedSecret;
  readonly code: SealedSecret;
}

export interface Cards {
  // The subject types of a card and of its group, whose short IDs the assistant gives.
  readonly entryType: string;
  readonly groupType: string;
  readonly readCard: WiredReadPort<[entryID: string], Card | null>;
  readonly listCards: WiredReadPort<[], readonly Card[]>;
  readonly seal: (card: Card) => CardSecrets;
}

// The exchange rates.

export interface Rate {
  // what one unit of the currency costs in dollars
  readonly dollars: string;
  readonly date: string;
}

export interface DayRates {
  // by the currency's code
  readonly dollars: Readonly<Record<string, string>>;
  readonly date: string;
}

interface AskedRates {
  readonly network: FeatureNetwork;
  readonly signal: AbortSignal;
}

export interface RateSource {
  // Where the rates come from, such as https://rates.example.
  readonly origin: string;

  // The rates of the newest day, or null for an answer that holds none.
  readonly readRates: (asked: AskedRates) => Promise<DayRates | null>;
}

export interface WalletOptions<View extends CheckoutView = CheckoutView> {
  readonly checkout: Checkout<View>;
  readonly cards: Cards;

  // Whether you act, for what only your page picks.
  readonly isOwner: (actor: Actor) => boolean;

  // Null for a nixie that can't pay, which then reads none.
  readonly rates: RateSource | null;

  // The part of a price in another currency that is added for the fee of your bank, such as 0.03.
  readonly conversionMargin: number;

  // what the assistant calls you
  readonly ownerName: string;
}

// What the payments work with.
export interface PayPlan<View extends CheckoutView> extends Pick<
  WalletOptions<View>,
  'cards' | 'checkout' | 'conversionMargin' | 'ownerName'
> {
  readonly files: Pick<Files, 'save' | 'stage'>;
}
