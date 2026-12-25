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
export const CONTEXT_OPERATIONS = ['memory.context', 'models.context'] as const;

// The effects that ask you whatever a rule says: a task gets a model that you marked to ask first, or
// may write the assistant's own notes, and a place is proposed. The last widens access, so it asks
// anyway. Here a task's card can name it among what may still ask.
export const ALWAYS_ASK_EFFECTS = [
  'tasks.use-guarded-model',
  'tasks.give-own-note',
  'places.propose',
] as const;

// What a task may wait for.
export const NIXIE_TRIGGERS = [
  'time.at',
  'time.repeats',
  'conversation.quiet',
  'texts.arrived',
] as const;

// How many messages in a row threads may wake each other with before one waits for you.
export const WAKE_LIMIT = 20;

// What a host command does, as a rule's effects: issue the codes that sign a device in while
// nobody can.
export const HOST_CODE_OPERATIONS = ['devices.issue-operator-code'] as const;

// What a host command does to the places you know, as a rule's effects.
export const HOST_PLACE_OPERATIONS = ['places.mark', 'places.remove'] as const;

// What sign-in does, as a rule's effects, before a client has a session.
export const SIGN_IN_OPERATIONS = ['devices.enrol'] as const;

// The tools that cost money for every use, each with the dollars it may cost until you change them.
// A tool shows on the page with its allowance before its feature is in.
export const PAID_TOOLS = {
  'web.search': { label: 'Web search', day: 5, month: 50 },
  'images.draw': { label: 'Drawing', day: 2, month: 20 },
  'recordings.ask': { label: 'Listening to recordings', day: 1, month: 10 },
  'calls.minute': { label: 'Calls', day: 5, month: 50 },
} as const;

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
  'rules.grant-task',
  'rules.suggest',
  'instructions.edit',
] as const satisfies readonly (keyof NixieOperations)[];

// The transport that your own client's capability takes, and that every passkey tap names.
export const WEB_TRANSPORT = 'http';

// What takes another tap than the usual one, which is a tap in the last ten minutes for whatever widens
// access. A code for one more browser takes none. Removing a passkey, and changing when a
// browser locks itself, each take a tap of their own.
export const TAP_LEVELS = {
  'devices.issue-code': 'none',
  'devices.revoke-passkey': 'fresh',
  'devices.set-auto-lock': 'fresh',
  'vault.set-up-lock': 'fresh',
  'vault.add-lock-copy': 'fresh',
  'vault.replace-recovery-copy': 'fresh',
  'secrets.reveal': 'fresh',

  // You can take a mark back at once. A proposal that lifts a block takes the tap of the lift.
  'places.mark': 'none',
  'places.propose': 'none',
  'places.lift-block': 'recent',
} as const satisfies Partial<Record<keyof NixieOperations, Tap>>;

// How long nixie keeps what each action returned before it erases it.
export const RESULTS_KEPT_MS = 365 * 24 * 60 * 60 * 1000;

// How much of a volume that nixie writes to is used, in percent, from which health says it is full.
export const DISK_FULL_PERCENT = 90;

// How long a stop waits on each worker, and then on search, before it reports them as abandoned.
export const NIXIE_STOP_TIMEOUT_MS = 5000;

// How long the work under way may go on once nixie is asked to stop, before its signals abort. A
// deployment gives the process 45 seconds before it kills it.
export const NIXIE_STOP_GRACE_MS = 30_000;
