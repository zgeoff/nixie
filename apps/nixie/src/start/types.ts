import type { Harness, LoopOptions, Outage } from '@heynixie/agent';
import type { CodingService, CodingSettings } from '@heynixie/coding';
import type { FileStorage } from '@heynixie/files';
import type { PartCheck } from '@heynixie/health';
import type { LiveFeeds } from '@heynixie/http-surface';
import type { Drawing, DrawingService } from '@heynixie/images';
import type {
  Actor,
  AnyScope,
  Clock,
  Feature,
  IDSource,
  KeyRing,
  Log,
  SealedSecret,
} from '@heynixie/kernel';
import type { LogExportPorts } from '@heynixie/log-export';
import type { MCPSettings } from '@heynixie/mcp';
import type { MemoryOptions } from '@heynixie/memory';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { ModelsOptions, RequestCopiesOptions } from '@heynixie/models';
import type { Network } from '@heynixie/network';
import type { PageReader } from '@heynixie/page-text';
import type { Listener, Listening } from '@heynixie/recordings';
import type { LaterTimes, SuggestOptions } from '@heynixie/rules';
import type { GuestProxies, PersistentKind } from '@heynixie/sandboxes';
import type { DrawingPage } from '@heynixie/screens';
import type { ScriptProcess } from '@heynixie/script-replay';
import type { Encoder } from '@heynixie/search';
import type { Sites } from '@heynixie/secrets';
import type { Store } from '@heynixie/storage';
import type { NixieCodeRunner } from '../code/build-code-feature.ts';
import type { NixieComputer, NixieComputerSettings } from '../computer/build-computer-feature.ts';
import type { NixieRuntime } from '../types.ts';
import type { NIXIE_ROLES } from './constants.ts';
import type { NixieMailSettings } from './pick-mail-settings.ts';
import type { NetworkSettings } from './pick-network-settings.ts';
import type { TextsSettings } from './pick-texts-settings.ts';
import type { NixieWebSettings } from './pick-web-settings.ts';

export type NixieRole = keyof typeof NIXIE_ROLES;

// The installation's actors by the roles the distribution declares.
export type Actors = Readonly<Record<NixieRole, Actor>>;

// A feature whose operations the host's types don't name, so a caller reaches them by name alone.
// oxlint-disable-next-line typescript/no-generated-empty-object-type -- the empty map adds nothing to the operations the host types
export type UntypedFeature = Feature<AnyScope, Record<never, never>>;

// The files that a deployment mounts for nixie, such as the sandbox host's token.
export interface MountedFiles {
  readonly readText: (path: string) => Promise<string>;

  // Each secret that was read from one, for the secrets service to scrub. It grows with each read.
  readonly secrets: Set<string>;
}

// A store that this process opened and holds, with the root key that reads it.
export interface HeldStore {
  readonly store: Store;
  readonly keyRing: KeyRing;

  // The root key in each form that a text writes it, for the secrets service to scrub.
  readonly rootKeyTexts: readonly string[];
}

export interface HostRefusal {
  readonly kind: 'refused';
  readonly reason: string;
  readonly detail: string;
}

// How a request to a model goes out, and what the deployment sets up until the user chooses a model.
export interface NixieModelDeps extends Pick<
  Partial<ModelsOptions<ProviderProfile>>,
  'providers' | 'first'
> {
  readonly harness: Harness<ProviderProfile>;

  // The sandboxes the harness sends from. Left out for a harness that opens none.
  readonly sandboxes?: { readonly kind: PersistentKind; readonly runtime: NixieRuntime };
}

// Where the model's scripts replay, and the runtime of that sandbox.
export interface NixieScripts {
  readonly runtime: NixieRuntime;
  readonly process: ScriptProcess;
}

interface NixieVaultSettings {
  // how long a sign-up stays unfinished before the user is told
  readonly pendingNoticeAfterMs: number | null;

  // how many pages of failed fills nixie keeps
  readonly failedPagesKept: number | null;
}

// What reads the text of a page, and the runtime of its sandbox.
interface NixiePages {
  readonly runtime: NixieRuntime;
  readonly reader: PageReader;
}

// The runtime of the sandbox that draws, which holds the image under its name.
interface NixieRenderer {
  readonly runtime: NixieRuntime;
  readonly image: string;
}

type InstalledDrawing = DrawingService['providers'][number];

interface AccountRequest {
  readonly secret: SealedSecret;
  readonly noteKeyRefused?: () => Promise<void>;
}

type DrawContext = Omit<Parameters<Drawing['draw']>[1], 'record'> & AccountRequest;

export interface DrawingAdapter extends InstalledDrawing {
  readonly keySites: Sites;
  readonly models: NonNullable<InstalledDrawing['models']>;
  readonly draw: (
    request: Parameters<Drawing['draw']>[0],
    context: DrawContext,
  ) => ReturnType<Drawing['draw']>;
  readonly listModels?: (context: DrawContext) => Promise<readonly unknown[] | { status: number }>;
}

type SoundInput = Parameters<Listening['ask']>[0];

type SoundContext = Omit<Parameters<Listening['ask']>[1], 'record'> & AccountRequest;

interface ListenerAdapter extends Pick<Listener, 'defaults' | 'name' | 'origin'> {
  readonly id: string;
  readonly keySites: Sites;
}

export type ListeningAdapter = ListenerAdapter &
  (
    | {
        readonly temporaryUploads: true;
        readonly ask: (
          input: SoundInput,
          context: SoundContext & { readonly sealRemoval: (url: string) => SealedSecret },
        ) => Promise<string>;
      }
    | {
        readonly temporaryUploads?: false;
        readonly ask: (input: SoundInput, context: SoundContext) => Promise<string>;
      }
  );

export interface MediaAdapters {
  readonly drawings?: readonly DrawingAdapter[];
  readonly listeners?: readonly ListeningAdapter[];
}

export interface NixieHostDeps {
  readonly media?: MediaAdapters;
  readonly clock: Clock;
  readonly ids: IDSource;

  // Where each line goes. The plan's own log cuts every secret the secrets service knows first.
  readonly log: Log;

  // The health of what the start opened, such as the store and its disk. Left out, health tells of
  // failing work alone.
  readonly checks?: readonly PartCheck[];

  // The deployment's model binding. Left out, each turn waits for one, as installation needs.
  readonly model?: NixieModelDeps;

  // The time nixie was off before this start. Left out, it was not off for long.
  readonly outage?: Outage;

  // Where the model's code runs. Left out, every code run refuses and says nixie has no code image.
  readonly code?: NixieCodeRunner;

  // Where the assistant's computer runs. Left out, nixie has none.
  readonly computer?: NixieComputer;

  // What the settings say for the pages of that computer. Left out, no solver, and the browser's own
  // language.
  readonly computerSettings?: NixieComputerSettings;

  // What the settings say for the vault. Each one that is null or left out takes nixie's default.
  readonly vaultSettings?: NixieVaultSettings;

  // Where previews of your screens are drawn and the packages of widgets are unpacked. Left out, nixie
  // draws none and takes none.
  readonly render?: NixieRenderer;

  // The way to the coding service that you connect. Left out, an atc gateway.
  readonly codingService?: CodingService;

  // The page that draws a preview, as the web build makes it, or null when the build has none.
  readonly readDrawingPage?: () => Promise<DrawingPage | null>;

  // Where the model's scripts replay. Left out, the model gets no execute.
  readonly scripts?: NixieScripts;

  // Where the pages of the web are read. Left out, every fetch refuses and says so.
  readonly pages?: NixiePages;

  // The model folder that search encodes meaning with. Left out, search runs on keywords alone, as
  // installation needs.
  readonly encoder?: Encoder;

  // The open pages of the web client, which get each step of the conversation's running turn and the
  // working line. Left out, nobody watches.
  readonly live?: Pick<LiveFeeds, 'watchers' | 'previewsFor' | 'writeTurnPreview'>;

  // When a page of the web client was last on screen, or null. Left out, none ever is.
  readonly readLastShownAtMs?: LiveFeeds['readLastShownAtMs'];

  // Where the files' sealed bytes go. Left out, the plan keeps no file, as a plan built only to be
  // listed needs.
  readonly fileStorage?: FileStorage;

  // The copies of model requests, whose sealed bytes go in a folder that no backup reads. Left out,
  // nixie offers to keep none.
  readonly requestCopies?: Omit<RequestCopiesOptions, 'scrubText' | 'ownerActorID'>;

  // What the network a start opens may reach. Left out, it reaches every public address and no other.
  readonly networkSettings?: NetworkSettings;

  // How nixie reaches the phone provider. Left out, each setting has its default.
  readonly textsSettings?: TextsSettings;

  // Makes that network. Left out, it is the one that finds each address as the machine does.
  readonly openNetwork?: (settings: NetworkSettings) => Network;

  // The origins on this machine where a tool server may be, such as the stand-in of the test build.
  // Left out, nixie refuses each server on its own machine. No setting holds this.
  readonly toolServerOrigins?: readonly string[];

  // Each secret the start read from a mounted file, for the secrets service to scrub. Left out, the secrets service knows
  // only the secrets it keeps.
  readonly mountedSecrets?: Set<string>;

  // The address that browsers reach nixie at, such as https://nixie.example. Left out, nothing serves
  // a browser, so nobody acts as you from one and nothing takes a passkey tap.
  readonly origin?: string;

  // The SHA-256 of each token that a dashboard or a probe reads with. Left out, nobody reads so.
  readonly readerTokenDigests?: readonly string[];
}

// How nixie suggests rules, and how long cards last.
export interface RuleSettings {
  readonly suggest: SuggestOptions;

  // the times a card offers when you put it off
  readonly laterTimes: LaterTimes;

  // how many days a card waits for your answer, by what it asks about
  readonly lapseDays: Readonly<Record<'action' | 'skill' | 'ruleChange' | 'prompt', number>>;
}

export interface GoogleSettings {
  // how often nixie looks for new mail in each account
  readonly gmailPollIntervalMs: number;
}

// How the waits for news from outside behave, whichever feature the news comes from.
export interface WakeSettings {
  // the longest that a wait collects news before it wakes
  readonly windowMs: number;

  // how long an answer still wakes whoever sent the mail
  readonly replyExpiryMs: number;
}

export interface NixiePlanOptions {
  // Left out, each setting is at its default.
  readonly ruleSettings?: RuleSettings;
  readonly google?: Partial<GoogleSettings>;
  readonly wakes?: Partial<WakeSettings>;

  // The IANA zone each time is in until a message of the user's carries one, such as
  // Australia/Sydney.
  readonly homeZone: string;

  // The name the owner's messages show the model. Left out, it is "your human".
  readonly ownerName?: string;

  // What web search and fetch run with. Left out, each limit keeps its usual value.
  readonly web?: NixieWebSettings;

  // What the mailbox runs with. Left out, each setting keeps its usual value.
  readonly mail?: NixieMailSettings;

  // How long one passkey tap covers what widens access in the same browser. Left out, 10 minutes.
  readonly passkeyWindowMinutes?: number;

  // The currency that each figure of what nixie spent also shows in, such as EUR. Left out, figures
  // show in dollars alone.
  readonly displayCurrency?: string;

  // Where the exchange rates come from, for that currency and for what a payment costs. Left out, it
  // is Frankfurter's public site.
  readonly ratesURL?: string;

  // The part of a price in another currency that is added for the fee of your bank. Left out, 0.03.
  readonly walletConversionMargin?: number;

  // What the settings change of how the agent's turns work.
  readonly loop?: LoopOptions;

  // How many days before a key's last one the assistant hears of it. 3 when left out.
  readonly keyWarnDays?: number;

  // How much of memory each turn gets. Each one left out takes memory's own default.
  readonly memory?: NixieMemorySettings;

  // The most characters one note holds. Left out, it is 50,000.
  readonly noteChars?: number;

  // What the user set about tool servers. Left out, each has its default.
  readonly mcp?: MCPSettings;

  // How long a steer waits, and which events of a coding session wake the assistant. Left out, each is
  // the coding feature's own.
  readonly codingSettings?: Partial<CodingSettings>;

  // How long after a page was last on screen an alert waits. Left out, it is 120 seconds.
  readonly noticePresenceSeconds?: number;

  // How long nixie waits for more before it tells your browsers. Left out, it is 30 seconds.
  readonly noticeBatchSeconds?: number;

  // The npm registry that the packages of widgets come from. Left out, it is the public one.
  readonly screensPackageRegistry?: string;

  // The bytes that every revision of one widget may take. Left out, it is 256 MiB.
  readonly projectsProjectBytes?: number;

  // The same of all widgets together. Left out, it is 4 GiB.
  readonly projectsTotalBytes?: number;
}

export type NixieMemorySettings = Pick<MemoryOptions, 'index' | 'triggers'>;

export interface NixieParts extends NixiePlanOptions, NixieHostDeps {
  // The one way out of nixie. Left out, no work reaches anything, as install and a plan built only to
  // be listed need.
  readonly network?: Network;

  // What a sandbox on the public web leaves through. Left out, no kind of sandbox may reach it.
  readonly guestProxies?: GuestProxies;

  // What the export of the whole log reads and writes through. Left out, the export fails, as on
  // install and a plan built only to be listed.
  readonly logExport?: LogExportPorts;
}
