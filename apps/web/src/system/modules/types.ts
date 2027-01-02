import type { InputOf, OperationName, OutputOf } from '@heynixie/contract';
import type { AnyRoute } from '@tanstack/react-router';
import type { ComponentType, ReactNode } from 'react';
import type { TapOpener } from '../passkeys/types.ts';
import type { LaterSettings } from '../questions/build-later-times.ts';
import type { SchemaDraft } from '../questions/collect-edits.ts';
import type { OfferedRule, SavedRule } from '../questions/find-rule-offer.ts';
import type { QuestionField } from '../questions/types.ts';
import type { InspectionSelection, ReadInspectedInput } from '../timeline/inspection/types.ts';
import type { InboxID, NixieClient, WireEvent } from '../types.ts';
import type { MessageSend } from '../unsent/build-message-send.ts';

export interface SubjectRef {
  readonly type: string;
  readonly id: string;
}

// The core features whose names any module may use. Add one here once a module watches it.
type CoreFeature =
  | 'agent'
  | 'devices'
  | 'events'
  | 'files'
  | 'kernel'
  | 'secrets'
  | 'threads'
  | 'timers';

// The names that a feature may use: its own and core's.
type NameFor<Feature extends string> = `${CoreFeature | Feature}.${string}`;

// The operations of this distribution that a feature declares.
type OperationOf<Feature extends string> = Extract<OperationName, `${Feature}.${string}`>;

// A forget that a feature declares. The contract names only what the browser may call, and a card can
// ask about a forget that the assistant alone may call.
type ForgetOf<Feature extends string> = `${Feature}.forget` | `${Feature}.forget-${string}`;

// The reads to do again when the stream sends an event whose kind starts with the prefix.
export interface LiveWatch {
  readonly subjectPrefixes?: readonly string[];
  readonly eventKindPrefix: string;
  readonly operations: readonly OperationName[];
}

export interface NavEntry {
  readonly label: string;
  readonly to: string;
  readonly exact?: boolean;
}

// The distribution can put related sections on a single settings page. A previous address
// stays usable and opens the corresponding section on the shared page.
export interface SettingsPanel {
  readonly page: NavEntry & { readonly group: string };
  readonly from?: string;
  readonly words: string;
  readonly Content: ComponentType;
  readonly order?: number;
}

export type NavArea = 'Yap' | 'Gossip' | 'Brain' | 'Stuff' | 'Friends' | 'Tinker';

// A note a module places in a thread's timeline by time, such as a change made during a turn.
export interface TimelineNote {
  readonly key: string;
  readonly atMs: number;
  readonly action?: TimelineAction;
}

// A feature can put the effect and its controls inside the call that caused it.
export interface TimelineAction {
  readonly actionID: string;
  readonly label: string;
  readonly details?: ReactNode;
}

export interface ShownThread {
  // The inbox of each agent that takes part or left. What an agent did names its inbox, never the
  // thread.
  readonly inboxIDs: readonly InboxID[];
  readonly actionIDs?: ReadonlySet<string>;

  // Earliest visible message time, inclusive. Null when the page has no messages yet.
  readonly sinceMs?: number | null;
}

// One module's notes, which it shows itself as one group at the end of each turn.
export interface TimelineNotes {
  readonly notes: readonly TimelineNote[];
  readonly isFailed: boolean;
  readonly retry: () => void;
  readonly render: (notes: readonly TimelineNote[]) => ReactNode;
}

// Something of a module's that a turn showed the model, as it was then.
export interface ShownItem {
  readonly id: string;
  readonly version: number;
}

export interface ShownItemsProps {
  readonly items: readonly ShownItem[];
  readonly threadID: InboxID;

  // when the turn ended, or null while it still works
  readonly untilMs: number | null;
}

// How a module shows what a turn showed the model of its own.
export interface ShownItemsView {
  // what the module's items start with in a turn's shownItems, such as memory
  readonly namespace: string;

  // such as: 2 memories
  readonly formatCount: (count: number) => string;
  readonly View: ComponentType<ShownItemsProps>;
}

export interface ModelRequestProps {
  readonly threadID: InboxID;
  readonly requestID: string;

  // when it went to the model
  readonly atMs: number;
}

export interface ThreadAgent {
  readonly agentID: string;

  // the ID that a rule names the agent by
  readonly shortID?: string;
  readonly name: string | null;
  readonly model?: string | null;
  readonly state: string;
}

export interface ThreadAgentsRead {
  readonly agents: readonly ThreadAgent[] | undefined;
  readonly defaultAgentID?: string | null | undefined;
  readonly isError: boolean;
  readonly refetch: () => void;
}

// The switch that lets one account do one thing.
export interface AccountControlsProps {
  readonly purpose: string;

  // An account by its connection ID, or the one that runs the conversation's model.
  readonly account: { readonly connectionID: string } | 'conversation';
}

export interface AccountPickerProps {
  readonly purpose: string;
  readonly provider?: string;
  readonly connectionID: string | null;
  readonly isDisabled?: boolean;
  readonly onPick: (
    connectionID: string | null,
    provider: string | null,
    suggestedModel: string | null,
  ) => void;
}

interface AccountChoice {
  readonly connectionID: string;
  readonly provider: string;
  readonly model: string;
  readonly name: string;
}

// The feature supplies its own change, including the settings to preserve on a partial edit.
interface AccountUse<Feature extends string> {
  readonly purpose: string;
  readonly read: OperationOf<Feature>;
  readonly event: NameFor<Feature>;
  readonly change: OperationOf<Feature>;
  readonly allow?: (
    connectionID: string,
  ) => Extract<OperationCall, { operation: OperationOf<Feature> }>;
  readonly needsName?: boolean;
  readonly choose: (
    choice: AccountChoice,
    read: ReadAct,
  ) => Promise<Extract<OperationCall, { operation: OperationOf<Feature> }>>;

  // What runs on the account now and ends when this use of it stops, such as "your call", to follow
  // "ends" in a sentence. null for nothing. It is asked again with the feature's own read.
  readonly describeStop?: (connectionID: string, read: ReadAct) => Promise<string | null>;
}

export interface ThreadModelPickerProps {
  readonly inline?: boolean;
  readonly disabled?: boolean;

  // what the field is called, "Model" when left out
  readonly label?: string;

  // what no choice means, the agent's default when left out
  readonly emptyLabel?: string;
  readonly agentID?: string | undefined;
  readonly model: string;
  readonly onChange: (model: string) => void;

  // A new thread needs a current choice. An existing one can still show a retired model.
  readonly onAvailabilityChange?: (available: boolean) => void;
}

export type OperationCall = {
  readonly [Name in OperationName]: { readonly operation: Name; readonly input: InputOf<Name> };
}[OperationName];

// One operation that erases something for good, with its input.
export type ForgetCall<Feature extends string = string> = {
  readonly [Name in OperationOf<Feature>]: {
    readonly operation: Name;
    readonly input: InputOf<Name>;
  };
}[OperationOf<Feature>];

// A file as the page that lists them shows it.
export interface ListedFile {
  readonly file: string;

  // null when its record is damaged
  readonly name: string | null;
  readonly threadID: string | null;
  readonly madeWith: SubjectRef | null;
}

// Where a file or a message came from, such as: From “Seed order”
export interface Origin {
  readonly label: string;
  readonly to?: string;

  // The place on the page that to opens.
  readonly hash?: string;
}

export interface SourceControlProps {
  readonly subject: SubjectRef;
  readonly shownBy: OperationName;
  readonly result?: unknown;
  readonly onForgotten?: (id: string) => void;
}

// A thread as a message from it shows it.
export interface SourceThread {
  readonly threadID: string;

  // When the message came, so the page can open there, or null for no such place.
  readonly atMs: number | null;
}

interface ModuleProviderProps {
  readonly children: ReactNode;

  // signs the owner out, with a notice, when nixie refuses the session
  readonly onSignedOut: () => void;
}

// A read the page shares: every namer that reads the same operation and input gets one cached
// answer, which the module's watch reads again.
export type ReadAct = <Name extends OperationName>(
  name: Name,
  input: InputOf<Name>,
) => Promise<OutputOf<Name>>;

export interface SubjectNamer {
  readonly types: readonly string[];

  // null when the feature has no record of the subject any more
  readonly name: (subject: SubjectRef, read: ReadAct) => Promise<string | null>;
}

export interface RuleEditorProps {
  readonly label: string;
  readonly rule: OfferedRule;
  readonly zone: string;
  readonly isReadOnly: boolean;

  // what the form said before the card folded, or null while it says what the action already holds
  readonly draft: SchemaDraft | null;

  // told null while the form says what the action already holds
  readonly onDraft: (draft: SchemaDraft | null) => void;
}

export interface RuleAddedProps {
  readonly saved: SavedRule;
}

// What a question's card shows of the rules, from the module that owns them.
export interface RuleCardParts<Feature extends string> {
  // The operation that suggests a rule. It asks for nothing, so leaving its card is one press.
  readonly suggestOperation: `${Feature}.${string}`;

  // edits the rule that a card suggests
  readonly RuleEditor: ComponentType<RuleEditorProps>;

  // the rule that Always allow saved
  readonly RuleAdded: ComponentType<RuleAddedProps>;
}

export interface ApprovalFieldProps {
  readonly field: string;
  readonly actorID: string;
  readonly actionID: string;
}

interface FollowedLine<Feature extends string> {
  // the operation whose card has the line
  readonly operation: OperationOf<Feature>;
  readonly label: string;

  // What the line says of the action's input with the edits in it, or null when the card needs no
  // such line. The card takes no approval of an edit until this answers.
  readonly readLine: (input: unknown, read: ReadAct) => Promise<string | null>;
}

// How an offer on a card stands now, which can change while the card waits.
export interface OfferStanding {
  // whether the card still offers it
  readonly isOffered: boolean;

  // what the card says above its buttons, such as that the place is blocked now. null for nothing
  readonly warning: string | null;
}

interface CardOfferCheck<Feature extends string> {
  // the operation that a card offers to run before it approves
  readonly operation: OperationOf<Feature>;
  readonly readStanding: (input: unknown, read: ReadAct) => Promise<OfferStanding>;
}

export interface ThreadPanelProps {
  readonly threadID: string;

  // The agents that take part in the thread now, without those that are retired or held.
  readonly agents: readonly { readonly agentID: string; readonly name: string }[];
}

interface SubjectLink {
  readonly to: string;

  // The words of the link, such as "Transcript".
  readonly label: string;
}

// One opt-in content module. The shell reads each module the build lists and imports none. A module
// writes its feature's name, as in WebModule<'files'>, and can then list only that feature's
// operations as its own. A list of modules is of WebModule<string>.
export interface WebModule<Feature extends string> {
  readonly name: Feature;
  readonly area?: NavArea;
  readonly settings?: NavEntry;
  readonly settingsGroup?: string;
  readonly settingsPanels?: readonly SettingsPanel[];
  readonly SessionControl?: ComponentType;
  readonly group?: string;
  readonly Sidebar?: ComponentType;
  readonly Glance?: ComponentType;

  // Lower numbers appear first in the work window. Ties keep the module order.
  readonly glanceOrder?: number;
  readonly nav?: readonly NavEntry[];

  // Left out of the bar and the routes when the session holds none of these operations.
  readonly needs?: readonly NameFor<Feature>[];
  readonly routes?: (root: AnyRoute) => readonly AnyRoute[];
  readonly watches?: readonly (LiveWatch & {
    readonly eventKindPrefix: NameFor<Feature>;
    readonly operations: readonly OperationOf<CoreFeature | Feature>[];
  })[];

  // Names subjects this module's feature owns, such as a call a question came from or a rule an
  // answer credits, as a noun phrase: the rule “Seed orders”.
  readonly subjects?: SubjectNamer & { readonly types: readonly NameFor<Feature>[] };

  // This module's own forget of a subject whose type its subjects name. Left out, the page runs
  // kernel.forget.
  readonly forgets?: (subject: SubjectRef) => ForgetCall<Feature>;

  // A separate control for the source of a file or a tool result.
  readonly SourceControl?: ComponentType<SourceControlProps>;

  // What this module can say of where a file came from. null for nothing.
  readonly describeFile?: (file: ListedFile, read: ReadAct) => Promise<Origin | null>;

  // The page of a thread that this module's feature runs, which a message from it links to. null for
  // any other thread, and for one whose subject was forgotten.
  readonly describeThread?: (thread: SourceThread, read: ReadAct) => Promise<Origin | null>;

  readonly linkThread?: (threadID: string) => string;

  // What this module shows in the top bar of any thread: a control, or a row under the bar.
  readonly ThreadPanel?: ComponentType<ThreadPanelProps>;

  // The page that says more of a subject whose type its subjects name, which a message about the
  // subject links to.
  readonly linkSubject?: (subjectID: string) => SubjectLink;

  // What a message that this module's feature sent says to you, when its words are for an agent. null
  // for words that the module doesn't know, which show as they came.
  readonly describeMessage?: (text: string) => string | null;

  // Whether the cards of a thread that this module's feature runs pop up above every page. Left out,
  // they pop up only over the page that shows the thread.
  readonly popsUpAnywhere?: (threadID: string) => boolean;

  // A mark on files that this module knows, such as "Sent to you", by the file's ID. The files page
  // asks once for each page of its list.
  readonly markFiles?: (
    files: readonly ListedFile[],
    read: ReadAct,
  ) => Promise<ReadonlyMap<string, string>>;

  // The zone nixie is set to. One module at most. With none, a page uses the browser's.
  readonly readZone?: (read: ReadAct) => Promise<string>;

  // The triggers of this module's feature that a time fires. A stop of the conversation ends the waits
  // for them, and leaves every other wait.
  readonly timerTriggers?: readonly NameFor<Feature>[];

  // The times that a card offers when you put it off. One module at most. Until it answers, or with
  // none, a card offers the client's own.
  readonly readLaterTimes?: (read: ReadAct) => Promise<LaterSettings>;

  // The operations of this module's feature that erase the user's text for good. The card that asks
  // about one says that backups made before it keep the text.
  readonly erasingOperations?: readonly (OperationOf<Feature> | ForgetOf<Feature>)[];

  // The operations whose approval opens a sign-in page in this browser.
  readonly signInOperations?: readonly OperationOf<Feature>[];

  // The operations whose approval shows a device sign-in code on the card.
  readonly signInCodeOperations?: readonly OperationOf<Feature>[];

  // The operations of this module's feature that run a program. The card that asks about one keeps
  // the program out of its fields and shows it in a closed part, "What nixie will run".
  readonly programOperations?: readonly OperationOf<Feature>[];

  // A script may run only for an agent, so its operation need not be callable by the browser.
  readonly javascriptInput?: {
    readonly operation: `${Feature}.${string}`;
    readonly field: string;
  };

  // The line of a card that says what the words of its action do, which the user can change there.
  readonly followedLine?: FollowedLine<Feature>;

  // Give a held action a recognisable title and a name for one read-only field.
  // The full recorded value stays available on the card.
  readonly approval?: {
    readonly operation: OperationOf<Feature>;
    readonly label: string;
    readonly preview: (fields: readonly QuestionField[]) => string | null;
    readonly Field: ComponentType<ApprovalFieldProps>;
  };

  // How an offer of this module's operation on a card stands now. The card reads it again when the
  // module's watch fires.
  readonly cardOfferCheck?: CardOfferCheck<Feature>;

  // One module at most. With none, a card edits a rule as JSON and shows no way to take one back.
  readonly ruleCardParts?: RuleCardParts<Feature>;

  // Each operation that posts what you write on one of this module's pages. The browser keeps an
  // unsent message with the operation's name, and asks here for its input when it sends it.
  readonly sends?: readonly MessageSend[];

  // The paths of this module's routes that fill the window, with no bar and no notices.
  readonly fullWindow?: readonly string[];

  // The one page of a session that is no browser of yours, such as a wall screen's. Such a session has
  // no live feed, no router and no other page.
  readonly sessionPage?: {
    readonly sessionKind: string;
    readonly Page: ComponentType<{ readonly onSignedOut: () => void }>;
  };

  // State the module keeps above every page, such as words the owner has not sent yet.
  readonly Provider?: ComponentType<ModuleProviderProps>;

  // A line above every page, with the shell's own, such as the bar of a call. It draws nothing while
  // it has nothing to say.
  readonly Notice?: ComponentType;

  // What a lock that you press would end in any tab of this browser, such as "Your call ends." The
  // page asks before it locks. null for nothing.
  readonly describeLock?: (read: ReadAct) => Promise<string | null>;

  readonly agentRetirement?: {
    readonly operation: OperationOf<Feature>;
    readonly label: string;
    readonly read: (
      read: ReadAct,
      agentID: string,
    ) => Promise<readonly { readonly id: string; readonly text: string }[]>;
  };

  // What the cover still offers while the browser is locked, such as a call's "Hang up". It shows
  // outside the module's Provider, because a lock drops everything that shows what nixie holds.
  readonly OnCover?: ComponentType;

  // Opens what this module keeps locked, when the tap of a press allows it. One module at most.
  readonly tapOpener?: TapOpener;

  // What you may do next, once this browser added the passkey. null for nothing.
  readonly readPasskeyNote?: (nixie: NixieClient, passkeyID: string) => Promise<ReactNode>;

  readonly useThreadAgents?: () => ThreadAgentsRead;
  readonly AccountControls?: ComponentType<AccountControlsProps>;
  readonly AccountPicker?: ComponentType<AccountPickerProps>;
  readonly accountRead?: {
    readonly operation: OperationOf<Feature>;
    readonly events: readonly NameFor<Feature>[];
  };
  readonly accountUse?: AccountUse<Feature>;

  readonly ThreadModelPicker?: ComponentType<ThreadModelPickerProps>;
  readonly shownItems?: ShownItemsView;

  // Opens what this module kept of a request to a model. It draws nothing for a request of which it
  // kept nothing.
  readonly ModelRequest?: ComponentType<ModelRequestProps>;
  readonly readModelInspection?: (
    nixie: NixieClient,
    selection: InspectionSelection,
    signal: AbortSignal,
  ) => ReturnType<ReadInspectedInput>;
  readonly shouldRefreshInspection?: (event: WireEvent) => boolean;

  // What this module adds to the timeline of the thread on show. A module whose notes belong to the
  // main conversation gives none for any other.
  readonly useTimelineNotes?: (thread: ShownThread) => TimelineNotes;
  readonly FileView?: ComponentType<{ readonly file: string }>;
}
