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

  // Whether nixie has a computer. Without one, no thread may ask for anything on it.
  readonly hasComputer: boolean;

  // Whether scripts have a place to run. Without one, no thread may start one.
  readonly hasScripts: boolean;

  // Whether a renderer is set, which unpacks a package. Without one, no thread may add one.
  readonly hasRenderer: boolean;

  // The features built before the table, whose usableBy says who may use what each one brings.
  readonly features: readonly Feature[];
}

export type NixieCapabilities = ReturnType<typeof buildNixieCapabilities>;

// Who may ask for each operation. The columns are you, each kind of thread by its feature's name,
// the host commands, sign-in, a wall screen, a reader's token, and context, for the reads nixie makes as a turn
// begins.
export function buildNixieCapabilities(options: NixieCapabilitiesOptions) {
  const threads = ['conversation', 'tasks'] as const;

  // A call has a fixed list: what the conversation has from the start, the record of a thread, what
  // reads a calendar, what starts a task, and the goodbye.
  const callers = [...threads, 'calls'] as const;
  const coders = options.hasCode ? threads : [];
  const computing = options.hasComputer ? threads : [];
  const computingAlone = options.hasComputer ? (['conversation'] as const) : [];
  const scripters = options.hasScripts ? threads : [];
  const packers = options.hasRenderer ? threads : [];

  return defineCapabilities<NixieOperations & Readonly<Record<NixieTrigger, unknown>>>(
    options.features,
  )({
    'notebook.read': ['you', ...callers],
    'notebook.list': ['you', ...threads],
    'notebook.find': ['you', ...callers],
    'notebook.versions': ['you', ...threads],
    'notebook.list-broken-links': ['you', ...threads],
    'notebook.forget': ['you', ...threads],
    'notebook.write': callers,
    'notebook.edit': callers,
    'notebook.edit-checklist': threads,
    'notebook.link': threads,
    'notebook.unlink': threads,
    'notebook.retire': threads,
    'notebook.restore': threads,
    'notebook.walk': threads,
    'skills.read': ['you', ...callers],
    'skills.write': ['you', 'conversation'],
    'skills.edit': ['you', 'conversation'],
    'skills.retire': ['you', 'conversation'],
    'skills.restore': ['you', 'conversation'],
    'time.now': ['you', ...callers],
    'time.skip': ['you', 'conversation'],
    'time.postpone': ['you', 'conversation'],
    'time.at': threads,
    'time.repeats': threads,
    'conversation.quiet': threads,
    'reminders.set': ['you', ...callers],
    'reminders.list': ['you', ...callers],
    'reminders.edit': ['you', ...threads],
    'reminders.skip': ['you', ...threads],
    'reminders.snooze': ['you', ...threads],
    'reminders.cancel': ['you', ...threads],
    'memory.remember': ['you', ...callers],
    'memory.edit': ['you', ...callers, 'host'],
    'memory.recall': ['you', ...callers, 'host'],
    'memory.retire': ['you', ...threads, 'host'],
    'memory.restore': ['you', ...threads, 'host'],
    'memory.pin': ['you', ...threads, 'host'],
    'memory.move-topic': ['you', ...threads],
    'memory.list-unused': ['you', ...threads],
    'moments.keep': threads,
    'moments.edit': ['you', ...threads],
    'moments.reflect': threads,
    'moments.link': ['you', ...threads],
    'moments.unlink': ['you', ...threads],
    'moments.retire': threads,
    'moments.restore': threads,
    'moments.find': ['you', ...threads],
    'moments.read': ['you', ...threads],
    'screens.view': ['you', 'screen'],
    'screens.tap': ['you', 'screen'],
    'screens.switch': ['you', 'screen'],
    'screens.list': ['you', ...threads],
    'screens.read': ['you', ...threads],
    'screens.show': ['you', ...threads],
    'screens.set-idle': ['you', ...threads],
    'screens.set-layout': ['you', ...threads],
    'screens.place': ['you', ...threads],
    'screens.save-layout': ['you', ...threads],
    'screens.restore-layout': ['you', ...threads],
    'screens.list-layouts': ['you', ...threads],
    'screens.remove-layout': ['you', ...threads],
    'screens.write-widget': ['you', ...threads],
    'screens.edit-widget': ['you', ...threads],
    'screens.publish-widget': ['you', ...threads],
    'screens.add-instance': ['you', ...threads],
    'screens.set-inputs': ['you', ...threads],
    'screens.send-to-page': ['you', ...threads],
    'screens.list-widgets': ['you', ...threads],
    'screens.read-widget': ['you', ...threads],
    'screens.preview': ['you', ...threads],
    'screens.preview-widget': ['you', ...threads],
    'screens.add-package': ['you', ...packers],
    'screens.retire': ['you', ...threads],
    'screens.restore': ['you', ...threads],
    'screens.changed': threads,
    'code.run': ['you', ...coders],
    'code.send-file': ['you', ...threads],
    'images.draw': threads,
    'images.import': threads,
    'images.name': threads,
    'images.pin': threads,
    'images.unpin': threads,
    'images.list': ['you', ...threads],
    'images.read': ['you', ...threads],
    'images.forget': ['you', ...threads],
    'images.profiles': threads,

    'coding.connect': ['you'],
    'coding.disconnect': ['you'],
    'coding.read-service': ['you'],
    'coding.open': ['you'],
    'coding.close': ['you'],
    'coding.forget': ['you'],
    'coding.start': threads,
    'coding.steer': threads,
    'coding.watch': threads,
    'coding.find-sessions': threads,
    'coding.message': ['you', ...threads],
    'coding.stop': ['you', ...threads],
    'coding.read': ['you', ...threads],
    'coding.list': ['you', ...threads],

    'computer.browser-open': computing,
    'computer.browser-navigate': computing,
    'computer.browser-reload': computing,
    'computer.browser-read': computing,
    'computer.browser-screenshot': computing,
    'computer.browser-scroll': computing,
    'computer.browser-click': computing,
    'computer.browser-fill': computing,
    'computer.browser-download': computing,
    'computer.browser-close': computing,
    'computer.screenshot': computing,
    'computer.screen-click': computing,
    'computer.screen-type': computing,
    'computer.screen-scroll': computing,
    'computer.run': computing,
    'computer.read-file': computing,
    'computer.write-file': computing,
    'computer.export-file': computing,

    // Only the conversation asks you for something at the screen. A task asks through it.
    'computer.hand-over': computingAlone,
    'computer.cancel-hand-over': computingAlone,
    'computer.take-back': computingAlone,

    // The Computer page. It says when nixie has no computer.
    'computer.watch': ['you'],
    'computer.take-over': ['you'],
    'computer.hand-back': ['you'],
    'computer.read': ['you'],

    // Your accounts, on the pages of the computer.
    'vault.list': ['you', ...computing],
    'vault.inspect': ['you', ...computing],
    'vault.sign-in': ['you', ...computing],
    'vault.sign-up': ['you', ...computing],
    'vault.change-password': ['you', ...computing],
    'vault.add-site': ['you', ...computing],

    // Your cards, at a checkout on the computer. You pay in your own browser, so nixie pays only for
    // its threads.
    'wallet.pay': computing,
    'wallet.read': ['you', ...computing],
    'wallet.cancel': computing,

    // A script reaches what the thread that started it reaches, so it has no column. You start none,
    // because a script works for a thread.
    'scripts.run': scripters,
    'scripts.result': ['you', ...scripters],
    'scripts.stop': ['you', ...scripters],
    'tasks.create': ['you', ...callers],
    'tasks.change': ['you', 'conversation'],
    'tasks.list': ['you', ...callers, 'reader'],
    'tasks.read': ['you', 'conversation', 'host'],
    'tasks.runs': ['you', 'conversation'],
    'tasks.stop': ['you', 'conversation', 'tasks', 'host'],

    // Only what starts a task picks its model, so a task gets it with tasks.create alone.
    'models.list-for-tasks': threads,
    'tasks.message': ['conversation', 'calls'],
    'tasks.questions': ['you', 'conversation'],

    // Each shares its tool name with tasks.message, so only one of the three goes to each caller.
    'tasks.send': ['tasks'],
    'tasks.post': ['you'],

    // What the assistant changed, and the way back, which the conversation shows you.
    'tasks.notices': ['you'],
    'tasks.undo': ['you'],

    // Only an ongoing task ends itself. Anyone else stops it.
    'tasks.end': ['tasks'],

    // The record of every thread, with what was said on it.
    'threads.read': ['you', ...callers],

    // What a thread waits for, itself or for another, and every wait of every thread.
    'threads.wait': ['you', ...threads],
    'threads.list-waits': ['you', ...threads],
    'threads.stop-wait': ['you', ...threads],

    // The agents. A thread may ask for a new one, which asks you first, because it widens access. Only
    // you read what one was given, and clone, change, retire and restore it.
    'agents.list': ['you', ...threads],
    'agents.create': ['you', ...threads],
    'agents.read': ['you'],
    'agents.clone': ['you'],
    'agents.edit': ['you'],
    'agents.retire': ['you'],
    'agents.restore': ['you'],

    // What a restore cut, for the page that shows it.
    'threads.read-restored': ['you', 'host'],

    // Only the asker takes a question back, and your own action never asks; you reject instead.
    'kernel.withdraw': threads,

    // What nixie did and why, found by its words too. A result's value stays yours.
    'kernel.activity': ['you', 'conversation', 'tasks'],

    // What is held and what keeps failing. A task has no part in either.
    'kernel.status': ['you', 'conversation'],

    'backups.stage': ['you', 'conversation', 'host'],
    'backups.read': ['you', 'conversation'],

    // Only the conversation proposes a mandate or a rule. What lets it do more always asks you.
    'rules.change': ['you', 'conversation'],
    'rules.list-standing': ['you', 'conversation', 'host'],
    'rules.propose-mandate': ['you', 'conversation'],
    'rules.end-mandate': ['you', 'host'],

    // The assistant blocks and takes off only what is on the list. It proposes the rest, on a card.
    'places.list': ['you', ...threads, 'host'],
    'places.block': ['you', ...threads],
    'places.remove': ['you', ...threads, 'host'],
    'places.propose': threads,
    'places.propose-contact': threads,
    'places.mark': ['you', 'host'],
    'places.rename': ['you'],
    'places.lift-block': ['you'],

    // The number, its account and its key are yours to give.
    'texts.connect': ['you'],
    'texts.disconnect': ['you'],
    'texts.read-number': ['you'],
    'texts.send': threads,
    'texts.list': threads,
    'texts.read': threads,
    'texts.forget': threads,
    'texts.arrived': threads,

    // Only nixie's own round suggests a rule.
    'rules.suggest': [],

    // Only rules' own worker asks for a task's rules, so your yes is always to a card that you saw.
    'rules.grant': [],
    'rules.take-back-grant': ['you'],

    // Your Google accounts are yours to connect, turn off and forget. The assistant sees which there are,
    // and works in them.
    'google.read-setup': ['you'],
    'google.set-client': ['you'],
    'google.remove-client': ['you'],
    'google.connect': ['you'],
    'google.turn-off': ['you'],
    'google.turn-on': ['you'],
    'google.forget-account': ['you'],
    'google.list-accounts': ['you', ...threads],
    'google.mail-arrived': threads,
    'google.mail-search': threads,
    'google.mail-read': threads,
    'google.mail-read-attachment': threads,
    'google.mail-label': threads,
    'google.mail-draft': threads,
    'google.mail-send': threads,
    'google.mail-reply': threads,
    'google.mail-send-draft': threads,
    'google.calendar-list': callers,
    'google.calendar-list-events': callers,
    'google.calendar-read-event': callers,
    'google.calendar-create-event': threads,
    'google.calendar-change-event': threads,
    'google.calendar-cancel-event': threads,
    'google.calendar-respond': threads,
    'google.drive-search': threads,
    'google.drive-read': threads,
    'google.drive-create': threads,
    'google.drive-change': threads,
    'google.drive-trash': threads,

    // The memory each turn starts with, which no model sees as a tool.
    'memory.context': ['you', 'context'],

    // Which Google accounts need you, which no model sees as a tool either.
    'google.read-status': ['context'],

    // Whether the key of its model ends soon, which no model sees as a tool either.
    'models.context': ['you', 'context'],

    'agent.interrupt': ['you', 'host'],
    'agent.transcript': ['you'],
    'agent.turns': ['you'],
    'agent.read-results': threads,
    'rules.list': ['you', 'host'],
    'rules.read-later-times': ['you'],
    'rules.history': ['you'],
    'rules.test': ['you'],
    'devices.issue-code': ['you'],

    'devices.rename': ['host'],

    // The host has these too, for when every browser or every passkey is lost.
    'devices.list': ['you', 'host'],
    'devices.list-passkeys': ['you', 'host'],
    'devices.revoke-passkey': ['you', 'host'],

    'devices.revoke': ['you'],
    'devices.sign-out': ['you', 'screen'],
    'devices.read-lock': ['you'],
    'devices.lock': ['you'],
    'devices.set-auto-lock': ['you'],
    'secrets.reveal': ['you'],
    'vault.read-entries': ['you'],
    'vault.add': ['you'],
    'vault.edit': ['you'],
    'vault.forget': ['you'],
    'vault.lock': ['you'],
    'vault.unlock': ['you'],
    'vault.add-group': ['you'],
    'vault.remove-group': ['you'],
    'vault.set-default-group': ['you'],
    'vault.read-lock': ['you'],
    'vault.set-up-lock': ['you'],
    'vault.add-lock-copy': ['you'],
    'vault.replace-recovery-copy': ['you'],
    'wallet.mark-not-charged': ['you'],
    'wallet.forget': ['you'],
    'models.read': ['you'],
    'models.read-sign-in': ['you'],
    'models.connect': ['you'],
    'models.disconnect': ['you'],
    'models.choose': ['you'],
    'models.set-model': ['you'],
    'models.keep-copies': ['you'],
    'models.read-copies': ['you'],
    'models.read-copy': ['you'],
    'recordings.ask': threads,
    'recordings.read': ['you'],
    'recordings.connect': ['you'],
    'recordings.change': ['you'],
    'recordings.disconnect': ['you'],
    'mcp.connect': ['you'],
    'mcp.find-sign-in': ['you'],
    'mcp.sign-in': ['you'],
    'mcp.disconnect': ['you'],
    'mcp.list-servers': ['you', 'conversation'],
    'images.read-settings': ['you'],
    'images.change-settings': ['you'],
    'images.connect': ['you'],
    'images.disconnect': ['you'],
    'notifications.read': ['you'],
    'notifications.turn-on': ['you'],
    'notifications.change-settings': ['you'],

    // Only the feature's own worker sends one.
    'notifications.push': [],
    'spending.read': ['you', 'host'],
    'spending.list-charges': ['you', 'host'],
    'calls.start': ['you'],
    'calls.answer': ['you'],
    'calls.decline': ['you'],
    'calls.hang-up': ['you'],
    'calls.listen': ['you'],
    'calls.read': ['you'],
    'calls.change': ['you'],
    'calls.connect': ['you'],
    'calls.disconnect': ['you'],

    'calls.ring': threads,
    'calls.brief': ['conversation'],
    'calls.list': callers,
    'calls.goodbye': ['calls'],
    'web.fetch': callers,
    'web.search': callers,
    'web.connection': ['you'],
    'web.connect': ['you'],
    'web.disconnect': ['you'],

    // You alone connect the mailbox, and forget a mail.
    'mail.list': ['you', ...threads],
    'mail.read': threads,
    'mail.save-attachment': threads,
    'mail.send': threads,
    'mail.reply': threads,
    'mail.arrived': threads,
    'mail.forget': ['you'],
    'mail.connect': ['you'],
    'mail.disconnect': ['you'],
    'mail.read-mailbox': ['you'],
    'conversation.post': ['you'],
    'conversation.read': ['you', 'reader'],
    'conversation.forget': ['you', 'conversation'],
    'conversation.retry': ['you'],
    'conversation.start-fresh': ['you'],
    'conversation.stop': ['you'],

    // The threads you and the assistant work in.
    'conversation.create': ['you', 'conversation'],
    'conversation.send': ['you', 'conversation'],
    'conversation.history': ['you', 'conversation'],
    'conversation.find': ['you', 'conversation'],
    'conversation.stop-check': ['you', 'conversation'],
    'conversation.change-model': ['you', 'conversation'],
    'screens.remove': ['you'],
    'screens.forget-widget': ['you'],
    'skills.list': ['you'],
    'skills.open': ['you'],
    'skills.switch': ['you'],
    'skills.notices': ['you'],
    'memory.forget': ['you', 'host'],
    'memory.list': ['you'],
    'memory.read-versions': ['you'],
    'notebook.open-private': ['you'],
    'memory.notices': ['you'],
    'memory.undo': ['you'],
    'moments.note': ['you'],
    'moments.remove-reflection': ['you'],
    'moments.find-items': ['you'],
    'moments.forget': ['you'],
    'instructions.list': ['you', 'conversation'],
    'instructions.preview': ['you'],
    'instructions.read': ['you', 'conversation'],
    'instructions.versions': ['you'],

    // No starter rule allows it, so a change that the conversation proposes asks you.
    'instructions.edit': ['you', 'conversation'],
    'reminders.forget': ['you'],
    'agents.forget': ['you'],
    'code.forget': ['you'],
    'code.read-sent': ['you'],
    'tasks.forget': ['you'],
    'tasks.read-wake-limit': ['you'],
    'tasks.set-wake-limit': ['you'],
    'kernel.answer': ['you', 'host'],
    'kernel.mark-seen': ['you'],
    'kernel.questions': ['you', 'host'],
    'kernel.result': ['you'],
    'kernel.forget': ['you'],
    'kernel.actors': ['you'],
    'kernel.pause': ['you', 'host'],
    'kernel.resume': ['you', 'host'],
    'files.upload': ['you'],
    'files.open': ['you'],
    'files.list': ['you'],
    'health.read': ['you'],
    'files.look': threads,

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
