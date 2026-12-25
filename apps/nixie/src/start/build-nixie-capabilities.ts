import { defineCapabilities } from '@heynixie/kernel';
import type { Feature } from '@heynixie/kernel';
import type { NixieOperations } from './build-nixie-features.ts';
import type { NIXIE_TRIGGERS, NixieFeatureName } from './constants.ts';

// A trigger's row names the conversation, which sets a wait, and the tasks that wait. A feature that is
// left out has no row for its triggers.
type NixieTrigger = Extract<(typeof NIXIE_TRIGGERS)[number], `${NixieFeatureName}.${string}`>;

export interface NixieCapabilitiesOptions {
  // Whether a code runner is set. Without one, no thread may ask for a code run.
  readonly hasCode: boolean;

  // Whether scripts have a place to run. Without one, no thread may start one.
  readonly hasScripts: boolean;

  // The features built before the table, whose usableBy says who may use what each one brings.
  readonly features: readonly Feature[];
}

export type NixieCapabilities = ReturnType<typeof buildNixieCapabilities>;

// Who may ask for each operation. The columns are you, each kind of thread by its feature's name,
// the host commands, sign-in, a reader's token, and context, for the reads nixie makes as a turn
// begins.
export function buildNixieCapabilities(options: NixieCapabilitiesOptions) {
  const threads = ['conversation', 'tasks'] as const;

  // A call asks for what the conversation does, but for what would start another call.
  const callers = [...threads, 'calls'] as const;
  const coders = options.hasCode ? callers : [];
  const scripters = options.hasScripts ? threads : [];

  return defineCapabilities<NixieOperations & Readonly<Record<NixieTrigger, unknown>>>(
    options.features,
  )({
    'notebook.write': ['you', ...callers],
    'notebook.edit': ['you', ...callers],
    'notebook.read': ['you', ...callers],
    'notebook.versions': ['you', ...callers],
    'notebook.list': ['you', ...callers],
    'notebook.find': ['you', ...callers],
    'notebook.link': ['you', ...callers],
    'notebook.retire': ['you', ...callers],
    'notebook.forget': ['you', ...callers],
    'skills.read': ['you', ...callers],
    'skills.write': ['you', ...callers],
    'skills.edit': ['you', ...callers],
    'skills.retire': ['you', ...callers],
    'skills.restore': ['you', ...callers],
    'time.now': ['you', ...callers],
    'time.skip': ['you', 'conversation', 'calls'],
    'time.postpone': ['you', 'conversation', 'calls'],
    'time.at': callers,
    'time.repeats': callers,
    'conversation.quiet': callers,
    'reminders.set': ['you', ...callers],
    'reminders.list': ['you', ...callers],
    'reminders.reschedule': ['you', ...callers],
    'reminders.cancel': ['you', ...callers],
    'memory.remember': ['you', ...callers],
    'memory.edit': ['you', ...callers],
    'memory.recall': ['you', ...callers],
    'memory.retire': ['you', ...callers],
    'memory.restore': ['you', ...callers],
    'memory.pin': ['you', ...callers],
    'code.run': ['you', ...coders],
    'code.send-file': ['you', ...threads],

    // A script reaches what the thread that started it reaches, so it has no column. You start none,
    // because a script works for a thread. A call hands longer work to a task.
    'scripts.run': scripters,
    'scripts.result': ['you', ...scripters],
    'scripts.stop': ['you', ...scripters],
    'tasks.create': ['you', 'conversation', 'calls'],
    'tasks.list': ['you', 'conversation', 'calls', 'reader'],
    'tasks.stop': ['you', 'conversation', 'calls'],

    // Only what starts a task picks its model.
    'models.list-for-tasks': ['conversation', 'calls'],
    'tasks.message': ['conversation', 'calls'],
    'tasks.questions': ['you', 'conversation', 'calls'],

    // Each shares its tool name with tasks.message, so only one of the three goes to each caller.
    'tasks.send': ['tasks'],
    'tasks.post': ['you'],

    // Only an ongoing task ends itself. Anyone else stops it.
    'tasks.end': ['tasks'],

    // The record of every thread, with what was said on it.
    'threads.read': ['you', ...callers],

    // What a thread waits for, itself or for another, and every wait of every thread.
    'threads.wait': ['you', ...callers],
    'threads.list-waits': ['you', ...callers],
    'threads.stop-wait': ['you', ...callers],

    // What a restore cut, for the page that shows it.
    'threads.read-restored': ['you'],

    // Only the asker takes a question back, and your own action never asks; you reject instead.
    'kernel.withdraw': callers,

    // What nixie did and why, found by its words too. A result's value stays yours.
    'kernel.activity': ['you', 'conversation', 'tasks', 'calls'],

    // What is held and what keeps failing. A task has no part in either.
    'kernel.status': ['you', 'conversation', 'calls'],

    'backups.stage': ['you', 'conversation', 'calls', 'host'],
    'backups.read': ['you', 'conversation', 'calls'],

    // Only the conversation proposes a mandate.
    'rules.list-standing': ['you', 'conversation', 'calls'],
    'rules.propose-mandate': ['you', 'conversation', 'calls'],
    'rules.end-mandate': ['you'],

    // Only nixie's own round suggests a rule.
    'rules.suggest': [],

    // The conversation offers the rules of a task it created. The offer always asks you.
    'rules.grant': ['you', 'conversation'],

    // The memory each turn starts with, which no model sees as a tool.
    'memory.context': ['you', 'context'],

    // Whether the key of its model ends soon, which no model sees as a tool either.
    'models.context': ['you', 'context'],

    'agent.interrupt': ['you'],
    'agent.transcript': ['you'],
    'agent.turns': ['you'],
    'agent.read-results': threads,
    'rules.list': ['you'],
    'rules.history': ['you'],
    'rules.change': ['you'],
    'rules.test': ['you'],
    'devices.issue-code': ['you'],
    'devices.list': ['you'],
    'devices.rename': ['you'],
    'devices.revoke': ['you'],
    'devices.sign-out': ['you'],
    'devices.list-passkeys': ['you'],
    'devices.revoke-passkey': ['you'],
    'devices.read-lock': ['you'],
    'devices.lock': ['you'],
    'devices.set-auto-lock': ['you'],
    'secrets.reveal': ['you'],
    'vault.read-lock': ['you'],
    'vault.set-up-lock': ['you'],
    'vault.add-lock-copy': ['you'],
    'vault.replace-recovery-copy': ['you'],
    'models.read': ['you'],
    'models.read-sign-in': ['you'],
    'models.connect': ['you'],
    'models.disconnect': ['you'],
    'models.choose': ['you'],
    'models.set-model': ['you'],
    'models.keep-copies': ['you'],
    'models.read-copies': ['you'],
    'models.read-copy': ['you'],
    'spending.read': ['you', 'host'],
    'spending.list-charges': ['you', 'host'],
    'spending.set-allowance': ['you'],
    'spending.show-in': ['you'],
    'notifications.read': ['you'],
    'notifications.turn-on': ['you'],
    'notifications.turn-off': ['you'],
    'notifications.change-settings': ['you'],

    // Only the feature's own worker sends one.
    'notifications.push': [],
    'calls.start': ['you'],
    'calls.answer': ['you'],
    'calls.decline': ['you'],
    'calls.hang-up': ['you'],
    'calls.listen': ['you'],
    'calls.read': ['you'],
    'calls.change': ['you'],
    'calls.connect': ['you'],
    'calls.disconnect': ['you'],

    // Neither makes sense on a call.
    'calls.ring': threads,
    'calls.brief': ['conversation'],
    'calls.list': ['you', ...callers],
    'calls.goodbye': ['calls'],
    'conversation.post': ['you'],
    'conversation.read': ['you', 'reader'],
    'conversation.forget': ['you'],
    'conversation.retry': ['you'],
    'conversation.start-fresh': ['you'],
    'skills.list': ['you'],
    'memory.forget': ['you'],
    'memory.notices': ['you'],
    'memory.undo': ['you'],
    'instructions.list': ['you', 'conversation', 'calls'],
    'instructions.read': ['you', 'conversation', 'calls'],
    'instructions.versions': ['you'],

    // No starter rule allows it, so a change that the conversation proposes asks you.
    'instructions.edit': ['you', 'conversation', 'calls'],
    'reminders.forget': ['you'],
    'code.forget': ['you'],
    'code.read-sent': ['you'],
    'tasks.forget': ['you'],
    'tasks.raise-limits': ['you'],
    'tasks.limits': ['you'],
    'tasks.set-limits': ['you'],
    'kernel.answer': ['you'],
    'kernel.mark-seen': ['you'],
    'kernel.questions': ['you'],
    'kernel.result': ['you'],
    'kernel.forget': ['you'],
    'kernel.actors': ['you'],
    'kernel.pause': ['you'],
    'kernel.resume': ['you'],
    'files.upload': ['you'],
    'files.open': ['you'],
    'files.list': ['you'],
    'health.read': ['you'],
    'files.look': callers,

    // The codes that sign a device in while nobody can.
    'devices.issue-operator-code': ['host'],

    // After a restore, and when every device may be in the wrong hands.
    'devices.sign-out-all': ['host'],

    // The whole log in clear text, so only a command typed on the host may ask for it.
    'log.export': ['host'],

    // Never reached by a signed-in client.
    'devices.enrol': ['sign-in'],
  });
}
