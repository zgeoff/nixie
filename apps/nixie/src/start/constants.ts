import type { Tap } from '@heynixie/rules';
import type { NixieFeatures, NixieOperations } from './build-nixie-features.ts';

// The name of each feature that is in. A list typed by it stops compiling when it names one that is
// left out.
export type NixieFeatureName = NixieFeatures['features'][number]['name'];

// The roles every installation stores an actor for, each with its label. The host runs the commands
// typed on the host, sign-in signs a browser in before it has a session, and a reader is a
// dashboard or a probe that holds a token of the settings.
export const NIXIE_ROLES = {
  owner: 'you',
  assistant: 'the assistant',
  host: 'the host',
  'sign-in': 'sign-in',
  reader: 'a reader',
} as const;

// Stand-in actors for reading what the features are, such as their tables, operations and tools,
// before any installation exists. None of those depends on an actor's ID.
export const LISTED_ACTORS = {
  owner: { id: 'owner', label: 'you' },
  assistant: { id: 'assistant', label: 'the assistant' },
  host: { id: 'host', label: 'the host' },
  'sign-in': { id: 'sign-in', label: 'sign-in' },
  reader: { id: 'reader', label: 'a reader' },
};

// The kind of session that a sign-in code gives, which acts as you.
export const APP_KIND = 'app';

// The kind of session that a token of the settings gives, which is also its caller's name in the
// capabilities table.
export const READER_KIND = 'reader';

// The kinds of thread, by the feature that runs each, as the capabilities table names them.
export const CONVERSATION_FEATURE = 'conversation' satisfies NixieFeatureName;
export const TASKS_FEATURE = 'tasks';

// The caller that the reads nixie makes as a turn begins stand under.
export const CONTEXT_CALLER = 'context';

// Those reads. They never ask, so a rule that asks before reads takes no memory away from a turn.
export const CONTEXT_OPERATIONS = ['memory.context'] as const;

// What a task may wait for.
export const NIXIE_TRIGGERS = ['time.at', 'time.repeats', 'conversation.quiet'] as const;

// How many messages in a row threads may wake each other with before one waits for you.
export const WAKE_LIMIT = 20;

// What a host command does, as a rule's effects: issue the codes that sign a device in while
// nobody can.
export const HOST_CODE_OPERATIONS = ['devices.issue-operator-code'] as const;

// What sign-in does, as a rule's effects, before a client has a session.
export const SIGN_IN_OPERATIONS = ['devices.enrol'] as const;

// The longest a mandate the conversation proposes may last.
export const MAX_MANDATE_HOURS = 24;

// Three alike approvals in 30 days suggest a rule, and a rejected or lapsed one stays away for 30.
export const SUGGEST_RULES = { approvals: 3, windowDays: 30, quietDays: 30 } as const;

// How long a copy of a model request stays, and the room all of them may take.
export const REQUEST_COPY_DAYS = 7;
export const REQUEST_COPY_BYTES = 2 * 1024 ** 3;

// A change to what the assistant knows or may do waits two weeks for your answer.
export const LONG_QUESTION_OPERATIONS = [
  'skills.write',
  'skills.edit',
  'skills.retire',
  'skills.restore',
  'rules.change',
  'rules.grant',
  'rules.suggest',
  'instructions.change',
] as const satisfies readonly (keyof NixieOperations)[];

// Pressing a control of a page, or filling one in. A site can put anything behind a control, so a card
// for one never offers to allow the next.
export const ONE_PRESS_EFFECTS = ['computer.send'] as const;

// The transport that your own client's capability takes, and that every passkey tap names.
export const WEB_TRANSPORT = 'http';

// What the vault's operations do beside the act that each is named for, as a rule's effects.
type VaultEffect = 'vault.end-locked' | 'vault.open-locked' | 'vault.widen-group';

// What asks you every time, whatever a rule allows: a new site for an entry, and an act that opens a
// locked entry.
export const ALWAYS_ASK_EFFECTS = [
  'vault.add-site',
  'vault.open-locked',
] as const satisfies readonly (VaultEffect | keyof NixieOperations)[];

// What takes another tap than the usual one, which is a tap in the last ten minutes for whatever widens
// access. A code for one more browser takes none. Removing a passkey, changing when a browser locks
// itself, and opening or replacing what is locked each take a tap of their own.
export const TAP_LEVELS = {
  'devices.issue-code': 'none',
  'devices.revoke-passkey': 'every-time',
  'devices.set-auto-lock': 'every-time',
  'vault.open-locked': 'every-time',
  'vault.unlock': 'every-time',
  'vault.end-locked': 'every-time',
  'vault.set-up-lock': 'every-time',
  'vault.add-lock-copy': 'every-time',
  'vault.replace-recovery-copy': 'every-time',
  'secrets.reveal': 'every-time',
  'vault.forget': 'recent',
  'vault.widen-group': 'recent',
} as const satisfies Partial<Record<VaultEffect | keyof NixieOperations, Tap>>;

// How long a sign-up stays unfinished before you are told.
export const PENDING_NOTICE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

// How many pages of failed fills nixie keeps.
export const FAILED_PAGES_KEPT = 50;

// How long nixie keeps what each action returned before it erases it.
export const RESULTS_KEPT_MS = 365 * 24 * 60 * 60 * 1000;

// How much of a volume that nixie writes to is used, in percent, from which health says it is full.
export const DISK_FULL_PERCENT = 90;

// How long a stop waits on each worker, and then on search, before it reports them as abandoned.
export const NIXIE_STOP_TIMEOUT_MS = 5000;

// How long the work under way may go on once nixie is asked to stop, before its signals abort. A
// deployment gives the process 45 seconds before it kills it.
export const NIXIE_STOP_GRACE_MS = 30_000;
