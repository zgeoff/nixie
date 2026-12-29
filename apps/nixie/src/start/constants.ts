import type { Effect } from '@heynixie/kernel';
import type { Tap } from '@heynixie/rules';
import type { NixieFeatures, NixieOperations } from './build-nixie-features.ts';
import type { GoogleSettings, RuleSettings, WakeSettings } from './types.ts';

// The name of each feature that is in. A list typed by it stops compiling when it names one that is
// left out.
export type NixieFeatureName = NixieFeatures['features'][number]['name'];

// The roles every installation stores an actor for, each with its label. The host runs the commands
// typed on the host, sign-in signs a browser in before it has a session, a reader is a dashboard or
// a probe that holds a token of the settings, and a screen is a browser on a wall.
export const NIXIE_ROLES = {
  owner: 'you',
  assistant: 'the assistant',
  host: 'the host',
  'sign-in': 'sign-in',
  reader: 'a reader',
  screen: 'a wall screen',
} as const;

// Stand-in actors for reading what the features are, such as their tables, operations and tools,
// before any installation exists. None of those depends on an actor's ID.
export const LISTED_ACTORS = {
  owner: { id: 'owner', label: 'you' },
  assistant: { id: 'assistant', label: 'the assistant' },
  host: { id: 'host', label: 'the host' },
  'sign-in': { id: 'sign-in', label: 'sign-in' },
  reader: { id: 'reader', label: 'a reader' },
  screen: { id: 'screen', label: 'a wall screen' },
};

// The kind of session that a sign-in code gives, which acts as you.
export const APP_KIND = 'app';

// The kind of session that a wall screen signs in with, which is also its caller's name in the
// capabilities table.
export const SCREEN_KIND = 'screen';

// The kind of session that a token of the settings gives, which is also its caller's name in the
// capabilities table.
export const READER_KIND = 'reader';

// The kinds of thread, by the feature that runs each, as the capabilities table names them.
export const CONVERSATION_FEATURE = 'conversation' satisfies NixieFeatureName;
export const TASKS_FEATURE = 'tasks';

// The caller that the reads nixie makes as a turn begins stand under.
export const CONTEXT_CALLER = 'context';

// Those reads. They never ask, so a rule that asks before reads takes no memory away from a turn.
export const CONTEXT_OPERATIONS = [
  'memory.context',
  'google.read-status',
  'models.context',
] as const;

// What the work of every added agent may use beside the tools it was given: the reads nixie makes as
// a turn begins, reading back what its own tools returned, and taking back its own question.
export const AGENT_KEPT_OPERATIONS = [
  ...CONTEXT_OPERATIONS,
  'agent.read-results',
  'calls.goodbye',
  'kernel.withdraw',
] as const satisfies readonly (keyof NixieOperations)[];

// What those reads and that withdrawal let an added agent do, as the card for one words it.
export const AGENT_KEPT_ACCESS =
  "It sees which of your Google accounts are connected and whether they work, sees when your model's key ends soon, rereads its own results, ends its calls and takes back its own questions.";

// The assistant's tools that no added agent may have. Each starts or steers a task, whose runs act as
// the assistant with the task's own tools and keep nothing of who asked, so an agent's limits would
// not reach them.
export const AGENT_WITHHELD_OPERATIONS: readonly string[] = [
  'tasks.create',
  'tasks.change',
  'tasks.message',
] satisfies readonly (keyof NixieOperations)[];

// What a task may wait for.
export const NIXIE_TRIGGERS = [
  'time.at',
  'time.repeats',
  'conversation.quiet',
  'texts.arrived',
  'google.mail-arrived',
  'screens.changed',
  'mail.arrived',
] as const;

// What starts a task by each trigger, for a wait that has no words of its own.
export const TRIGGER_DESCRIPTIONS = {
  'time.at': 'One time comes.',
  'time.repeats': 'A time comes again and again.',
  'conversation.quiet': 'The conversation has been quiet for a while.',
  'texts.arrived': "A text arrives at the assistant's phone number.",
  'google.mail-arrived': 'A mail arrives in one of the Google accounts.',
  'screens.changed': 'A wall screen goes online or offline.',
  'mail.arrived': "A mail arrives in the assistant's own mailbox.",
} as const satisfies Record<(typeof NIXIE_TRIGGERS)[number], string>;

// Each kind of place that a task may list, for your one yes to cover what its tools change there.
export const TASK_PLACE_KINDS = [
  'address',
  'host',
  'origin',
  'payment-frame',
  'repository-host',
  'server',
] as const;

// The memory and skill operations that a task has by a setting of its own, and what comes with the tool
// that starts a task. Memory brings some of its tools to a task by itself. The others need memory and
// also have to be named by the task's list of tools, when it has one.
export const TASK_SETTING_TOOLS = {
  memoryReads: ['memory.recall', 'memory.list-unused'],
  memoryWrites: [
    'memory.remember',
    'memory.edit',
    'memory.retire',
    'memory.restore',
    'memory.pin',
    'memory.move-topic',
    'memory.forget',
    'memory.list',
    'memory.read-versions',
    'memory.notices',
    'memory.undo',

    // This one only reads. Opening a kept moment needs memory, but it can't come by itself, because a
    // task whose list of tools leaves it out would then get it.
    'moments.read',
  ],
  skillReads: ['skills.read'],
  starterReads: ['models.list-for-tasks'],
} as const satisfies Record<string, readonly (keyof NixieOperations)[]>;

// What a host command does, as a rule's effects: issue the codes that sign a device in while
// nobody can.
export const HOST_CODE_OPERATIONS = ['devices.issue-operator-code'] as const;

// What a host command does to the places you know, as a rule's effects.
export const HOST_PLACE_OPERATIONS = ['places.mark', 'places.remove'] as const;

// What the host's commands do with rules, cards and mandates, which a starter rule allows.
export const HOST_APPROVAL_ACTIONS = [
  'rules.list',
  'rules.list-standing',
  'rules.end-mandate',
  'kernel.questions',
  'kernel.answer',
] as const satisfies readonly (keyof NixieOperations)[];

// What the host's commands do with memory.
export const HOST_MEMORY_ACTIONS = [
  'memory.recall',
  'memory.edit',
  'memory.retire',
  'memory.restore',
  'memory.pin',
  'memory.forget',
] as const satisfies readonly (keyof NixieOperations)[];

// What the host's commands do to a task that can't be undone, which a starter rule allows.
export const HOST_TASK_ACTIONS = [
  'agent.interrupt',
  'tasks.stop',
] as const satisfies readonly (keyof NixieOperations)[];

// Every operation that a host command runs by name, for when no browser can sign in. The host socket
// runs no other by name.
export const HOST_ACTIONS = [
  ...HOST_CODE_OPERATIONS,
  ...HOST_APPROVAL_ACTIONS,
  ...HOST_MEMORY_ACTIONS,
  ...HOST_TASK_ACTIONS,
  'tasks.read',
  'kernel.pause',
  'kernel.resume',
  'threads.read-restored',
  'places.list',
  ...HOST_PLACE_OPERATIONS,
  'spending.read',
  'spending.list-charges',
  'devices.list',
  'devices.rename',
  'devices.list-passkeys',
  'devices.revoke-passkey',
] as const satisfies readonly (keyof NixieOperations)[];

// What sign-in does, as a rule's effects, before a client has a session.
export const SIGN_IN_OPERATIONS = ['devices.enrol'] as const;

// What a wall screen does, as a rule's effects.
export const WALL_SCREEN_OPERATIONS = [
  'screens.view',
  'screens.tap',
  'screens.switch',
  'devices.sign-out',
] as const;

// What changes what your screens show, as a rule's effects. A saved layout that goes can't come back,
// so taking one away is left out.
export const SCREEN_CHANGES = [
  'screens.show',
  'screens.set-idle',
  'screens.set-layout',
  'screens.place',
  'screens.save-layout',
  'screens.restore-layout',
  'screens.preview',
  'screens.preview-widget',
  'screens.write-widget',
  'screens.edit-widget',
  'screens.publish-widget',
  'screens.add-instance',
  'screens.set-inputs',
  'screens.send-to-page',
  'screens.retire',
  'screens.restore',
] as const satisfies readonly (keyof NixieOperations)[];

// The bytes that the files of one widget may take over all its versions, and those of every widget.
export const WIDGET_FILE_LIMITS = {
  projectBytes: 256 * 1024 ** 2,
  totalBytes: 4 * 1024 ** 3,
} as const;

// How long an alert waits after a page was last on screen, and how long nixie waits for more to tell
// of at once, unless a setting says otherwise.
export const NOTICE_WAITS = { presenceSeconds: 120, batchSeconds: 30 } as const;

// Where the packages of widgets come from, unless a setting names another registry.
export const PACKAGE_REGISTRY = 'https://registry.npmjs.org';

// The tools that cost money for every use, each with its label. A tool shows on the page before its
// first use.
export const PAID_TOOLS = {
  'web.search': 'Web search',
  'images.draw': 'Drawing',
  'recordings.ask': 'Listening to recordings',
  'calls.minute': 'Calls',
} as const;

// Where the rate of the second currency comes from until you name another site.
export const DEFAULT_RATES_URL = 'https://api.frankfurter.dev/v1';

// The part of a price in another currency that is added for the fee of your bank.
export const WALLET_CONVERSION_MARGIN = 0.03;

// The settings of the rules and the approvals that a deployment leaves out.
export const RULE_SETTINGS = {
  suggest: { approvals: 3, windowDays: 30, quietDays: 30 },
  laterTimes: { afterMinutes: 60, eveningAt: '18:00', morningAt: '08:00' },
  lapseDays: { action: 3, skill: 14, ruleChange: 14, prompt: 14 },
} as const satisfies RuleSettings;

// The settings of Google that a deployment leaves out: 2 minutes and 2 days.
export const GOOGLE_SETTINGS = {
  gmailPollIntervalMs: 2 * 60 * 1000,
  breakNoticeMs: 2 * 24 * 60 * 60 * 1000,
} as const satisfies GoogleSettings;

// The settings of the waits for news from outside that a deployment leaves out: 15 minutes and 7 days.
export const WAKE_SETTINGS = {
  windowMs: 15 * 60 * 1000,
  replyExpiryMs: 7 * 24 * 60 * 60 * 1000,
} as const satisfies WakeSettings;

// The changes to what the assistant knows or may do, by the setting that says how long each waits for
// your answer.
export const LONG_QUESTIONS = {
  skill: ['skills.write', 'skills.edit', 'skills.retire', 'skills.restore'],
  ruleChange: ['rules.change', 'rules.grant', 'rules.suggest'],
  prompt: ['instructions.edit'],
} as const satisfies Partial<
  Record<keyof RuleSettings['lapseDays'], readonly (keyof NixieOperations)[]>
>;

export const LONG_QUESTION_OPERATIONS = Object.values(LONG_QUESTIONS).flat();

// What the vault's operations do beside the act that each is named for, as a rule's effects.
type VaultEffect = 'vault.end-locked' | 'vault.open-locked' | 'vault.widen-group';

// The same for a payment.
type WalletEffect = 'wallet.open-locked' | 'wallet.repeat-unconfirmed' | 'wallet.unclear-total';

// What asks whatever a rule says, beside what widens access, such as an act that opens a locked entry
// and a payment that may be the second one.
export const ALWAYS_ASK: readonly Effect[] = [
  'agents.create',
  'tasks.give-own-note',
  'vault.add-site',
  'vault.open-locked',
  'wallet.repeat-unconfirmed',
  'wallet.unclear-total',
  'wallet.open-locked',
];

// Pressing a control of a page, or filling one in. A site can put anything behind a control, so a card
// for one never offers to allow the next.
export const ONE_PRESS_EFFECTS = ['computer.send'] as const;

// The transport that your own client's capability takes, and that every passkey tap names.
export const WEB_TRANSPORT = 'http';

// What takes another tap than the usual one, which is a tap in the last ten minutes for whatever widens
// access. A code for one more browser takes none. Removing a passkey, changing when a browser locks
// itself, and opening or replacing what is locked each take a tap of their own.
export const TAP_LEVELS = {
  'devices.issue-code': 'none',
  'devices.revoke-passkey': 'every-time',
  'devices.set-auto-lock': 'every-time',
  'vault.open-locked': 'every-time',
  'wallet.open-locked': 'every-time',
  'vault.unlock': 'every-time',
  'vault.end-locked': 'every-time',
  'vault.set-up-lock': 'every-time',
  'vault.add-lock-copy': 'every-time',
  'vault.replace-recovery-copy': 'every-time',
  'secrets.reveal': 'every-time',
  'vault.forget': 'recent',
  'vault.widen-group': 'recent',

  // You can take a mark back at once.
  'places.mark': 'none',
} as const satisfies Partial<Record<VaultEffect | WalletEffect | keyof NixieOperations, Tap>>;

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
