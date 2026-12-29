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
  const callers = ['conversation', 'tasks', 'calls'] as const;
  const ordinaryCallers = ['conversation', 'calls'] as const;
  const coders = options.hasCode ? callers : [];
  const computing = options.hasComputer ? callers : [];
  const scripters = options.hasScripts ? callers : [];
  const packers = options.hasRenderer ? callers : [];

  return defineCapabilities<NixieOperations & Readonly<Record<NixieTrigger, unknown>>>(
    options.features,
  )({
    'notebook.read': ['you', ...callers],
    'notebook.list': ['you', ...callers],
    'notebook.find': ['you', ...callers],
    'notebook.versions': ['you', ...callers],
    'notebook.list-broken-links': ['you', ...callers],
    'notebook.forget': ['you', ...callers],
    'notebook.write': callers,
    'notebook.edit': callers,
    'notebook.edit-checklist': callers,
    'notebook.link': callers,
    'notebook.unlink': callers,
    'notebook.retire': callers,
    'notebook.restore': callers,
    'notebook.walk': callers,
    'skills.read': ['you', ...callers],
    'skills.write': ['you', ...callers],
    'skills.edit': ['you', ...callers],
    'skills.retire': ['you', ...callers],
    'skills.restore': ['you', ...callers],
    'time.now': ['you', ...callers],
    'time.skip': ['you', ...callers],
    'time.postpone': ['you', ...callers],
    'time.at': callers,
    'time.repeats': callers,
    'conversation.quiet': callers,
    'reminders.set': ['you', ...callers],
    'reminders.list': ['you', ...callers],
    'reminders.edit': ['you', ...callers],
    'reminders.skip': ['you', ...callers],
    'reminders.snooze': ['you', ...callers],
    'reminders.cancel': ['you', ...callers],
    'memory.remember': ['you', ...callers],
    'memory.edit': ['you', ...callers, 'host'],
    'memory.recall': ['you', ...callers, 'host'],
    'memory.retire': ['you', ...callers, 'host'],
    'memory.restore': ['you', ...callers, 'host'],
    'memory.pin': ['you', ...callers, 'host'],
    'memory.move-topic': ['you', ...callers],
    'memory.list-unused': ['you', ...callers],
    'moments.keep': callers,
    'moments.edit': ['you', ...callers],
    'moments.reflect': callers,
    'moments.link': ['you', ...callers],
    'moments.unlink': ['you', ...callers],
    'moments.retire': callers,
    'moments.restore': callers,
    'moments.find': ['you', ...callers],
    'moments.read': ['you', ...callers],
    'screens.view': ['you', 'screen'],
    'screens.tap': ['you', 'screen'],
    'screens.switch': ['you', ...callers, 'screen'],
    'screens.list': ['you', ...callers],
    'screens.read': ['you', ...callers],
    'screens.show': ['you', ...callers],
    'screens.set-idle': ['you', ...callers],
    'screens.set-layout': ['you', ...callers],
    'screens.place': ['you', ...callers],
    'screens.save-layout': ['you', ...callers],
    'screens.restore-layout': ['you', ...callers],
    'screens.list-layouts': ['you', ...callers],
    'screens.remove-layout': ['you', ...callers],
    'screens.write-widget': ['you', ...callers],
    'screens.edit-widget': ['you', ...callers],
    'screens.publish-widget': ['you', ...callers],
    'screens.add-instance': ['you', ...callers],
    'screens.set-inputs': ['you', ...callers],
    'screens.send-to-page': ['you', ...callers],
    'screens.list-widgets': ['you', ...callers],
    'screens.read-widget': ['you', ...callers],
    'screens.preview': ['you', ...callers],
    'screens.preview-widget': ['you', ...callers],
    'screens.add-package': ['you', ...packers],
    'screens.retire': ['you', ...callers],
    'screens.restore': ['you', ...callers],
    'screens.changed': callers,
    'code.run': ['you', ...coders],
    'code.send-file': ['you', ...callers],
    'images.draw': callers,
    'images.import': callers,
    'images.name': callers,
    'images.pin': callers,
    'images.unpin': callers,
    'images.list': ['you', ...callers],
    'images.read': ['you', ...callers],
    'images.forget': ['you', ...callers],
    'images.profiles': callers,

    'coding.connect': ['you', ...callers],
    'coding.disconnect': ['you', ...callers],
    'coding.read-service': ['you', ...callers],
    'coding.open': ['you', ...callers],
    'coding.close': ['you', ...callers],
    'coding.forget': ['you', ...callers],
    'coding.start': callers,
    'coding.steer': callers,
    'coding.choose': callers,
    'coding.watch': callers,
    'coding.find-sessions': callers,
    'coding.message': ['you', ...callers],
    'coding.stop': ['you', ...callers],
    'coding.read': ['you', ...callers],
    'coding.list': ['you', ...callers],

    'computer.browser-open': computing,
    'computer.browser-navigate': computing,
    'computer.browser-reload': computing,
    'computer.browser-read': computing,
    'computer.browser-screenshot': computing,
    'computer.browser-scroll': computing,
    'computer.browser-click': computing,
    'computer.browser-fill': computing,
    'computer.browser-download': computing,
    'computer.browser-upload': computing,
    'computer.browser-close': computing,
    'computer.screenshot': computing,
    'computer.screen-click': computing,
    'computer.screen-type': computing,
    'computer.screen-scroll': computing,
    'computer.run': computing,
    'computer.read-file': computing,
    'computer.write-file': computing,
    'computer.export-file': computing,

    'computer.hand-over': computing,
    'computer.cancel-hand-over': computing,
    'computer.take-back': computing,

    // The Computer page. It says when nixie has no computer.
    'computer.watch': ['you'],
    'computer.take-over': ['you'],
    'computer.hand-back': ['you'],
    'computer.read': ['you', ...callers],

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
    'wallet.mark-paid': computing,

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

    'models.list': ['you', ...callers],

    // What starts a legacy task can still pick its model.
    'models.list-for-tasks': callers,
    'tasks.message': ['conversation', 'calls'],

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
    'threads.wait': ['you', ...callers],
    'threads.list-waits': ['you', ...callers],
    'threads.stop-wait': ['you', ...callers],

    'agents.choose-default': ['you'],
    'agents.list': ['you', ...callers],
    'agents.create': ['you', ...callers],
    'agents.clone': ['you', ...callers],
    'agents.edit': ['you', ...callers],
    'agents.retire': ['you', ...callers],

    // What a restore cut, for the page that shows it.
    'threads.read-restored': ['you', 'host'],

    // Only the asker takes a question back, and your own action never asks; you reject instead.
    'kernel.withdraw': callers,

    // What nixie did and why, found by its words too.
    'kernel.activity': ['you', ...callers],

    // What is held and what keeps failing.
    'kernel.status': ['you', ...callers],

    // What lets the assistant do more always asks you.
    'rules.change': ['you', ...callers],
    'rules.list-standing': ['you', ...callers, 'host'],
    'rules.propose-mandate': ['you', ...callers],
    'rules.end-mandate': ['you', ...callers, 'host'],

    // A mark or a lift lets something new in, so nixie asks first when the assistant calls one.
    'places.list': ['you', ...callers, 'host'],
    'places.block': ['you', ...callers],
    'places.remove': ['you', ...callers, 'host'],
    'places.mark': ['you', ...callers, 'host'],
    'places.rename': ['you', ...callers],
    'places.lift-block': ['you', ...callers],

    'texts.connect': ['you', ...callers],
    'texts.disconnect': ['you', ...callers],
    'texts.read-number': ['you', ...callers],
    'texts.send': callers,
    'texts.list': callers,
    'texts.read': callers,
    'texts.forget': callers,
    'texts.arrived': callers,

    // Only nixie's own round suggests a rule.
    'rules.suggest': [],

    // Only rules' own worker asks for a task's rules, so your yes is always to a card that you saw.
    'rules.grant': [],
    'rules.take-back-grant': ['you', ...callers],

    'google.read-setup': ['you', ...callers],
    'google.set-client': ['you', ...callers],
    'google.remove-client': ['you', ...callers],
    'google.connect': ['you', ...callers],
    'google.turn-off': ['you', ...callers],
    'google.turn-on': ['you', ...callers],
    'google.forget-account': ['you', ...callers],
    'google.list-accounts': ['you', ...callers],
    'google.mail-arrived': callers,
    'google.mail-search': callers,
    'google.mail-read': callers,
    'google.mail-read-attachment': callers,
    'google.mail-label': callers,
    'google.mail-draft': callers,
    'google.mail-send': callers,
    'google.mail-reply': callers,
    'google.mail-send-draft': callers,
    'google.calendar-list': callers,
    'google.calendar-list-events': callers,
    'google.calendar-read-event': callers,
    'google.calendar-create-event': callers,
    'google.calendar-change-event': callers,
    'google.calendar-cancel-event': callers,
    'google.calendar-respond': callers,
    'google.drive-search': callers,
    'google.drive-read': callers,
    'google.drive-create': callers,
    'google.drive-change': callers,
    'google.drive-edit-doc': callers,
    'google.drive-read-sheet': callers,
    'google.drive-edit-sheet': callers,
    'google.drive-trash': callers,

    // The memory each turn starts with, which no model sees as a tool.
    'memory.context': ['you', 'context'],

    // Which Google accounts need you, which no model sees as a tool either.
    'google.read-status': ['context'],

    // Whether the key of its model ends soon, which no model sees as a tool either.
    'models.context': ['you', 'context'],

    'agent.interrupt': ['you', 'host'],
    'agent.transcript': ['you'],
    'agent.turns': ['you'],
    'agent.read-results': callers,
    'rules.list': ['you', ...callers, 'host'],
    'rules.read-later-times': ['you'],
    'rules.history': ['you', ...callers],
    'rules.test': ['you', ...callers],
    'devices.issue-code': ['you', ...callers],

    'devices.rename': ['host'],

    // The host has these too, for when every browser or every passkey is lost.
    'devices.list': ['you', ...callers, 'host'],
    'devices.list-passkeys': ['you', ...callers, 'host'],
    'devices.revoke-passkey': ['you', 'host'],

    'devices.revoke': ['you', ...callers],
    'devices.sign-out': ['you', 'screen'],
    'devices.read-lock': ['you'],
    'devices.lock': ['you'],
    'devices.set-auto-lock': ['you'],
    'secrets.reveal': ['you'],
    'vault.read-entries': ['you', ...callers],
    'vault.add': ['you', ...callers],
    'vault.edit': ['you', ...callers],
    'vault.forget': ['you', ...callers],
    'vault.lock': ['you', ...callers],
    'vault.unlock': ['you', ...callers],
    'vault.add-group': ['you', ...callers],
    'vault.remove-group': ['you', ...callers],
    'vault.set-default-group': ['you', ...callers],
    'vault.read-lock': ['you', ...callers],
    'vault.set-up-lock': ['you'],
    'vault.add-lock-copy': ['you'],
    'vault.replace-recovery-copy': ['you'],
    'wallet.mark-not-charged': ['you', ...callers],
    'wallet.forget': ['you', ...callers],
    'models.read': ['you', ...callers],
    'models.read-sign-in': ['you', ...callers],
    'models.connect': ['you', ...callers],
    'models.disconnect': ['you', ...callers],
    'models.choose': ['you', ...callers],
    'models.set-model': ['you', ...callers],
    'models.keep-copies': ['you', ...callers],
    'models.read-copies': ['you', ...callers],
    'models.read-copy': ['you', ...callers],
    'models.inspect-reply': ['you'],
    'models.inspect-request': ['you'],
    'models.inspect-reply-reference': callers,
    'models.inspect-request-reference': callers,
    'recordings.ask': callers,
    'recordings.read': ['you', ...callers],
    'recordings.connect': ['you', ...callers],
    'recordings.change': ['you', ...callers],
    'recordings.disconnect': ['you', ...callers],
    'mcp.connect': ['you', ...callers],
    'mcp.find-sign-in': ['you', ...callers],
    'mcp.sign-in': ['you', ...callers],
    'mcp.disconnect': ['you', ...callers],
    'mcp.list-servers': ['you', ...callers],
    'images.read-settings': ['you', ...callers],
    'images.change-settings': ['you', ...callers],
    'images.connect': ['you', ...callers],
    'images.disconnect': ['you', ...callers],
    'notifications.read': ['you', ...callers],
    'notifications.turn-on': ['you'],
    'notifications.turn-off': ['you'],
    'notifications.change-settings': ['you', ...callers],

    // Only the feature's own worker sends one.
    'notifications.push': [],
    'notifications.send': callers,
    'spending.read': ['you', ...callers, 'host'],
    'spending.list-charges': ['you', ...callers, 'host'],
    'calls.start': ['you'],
    'calls.answer': ['you'],
    'calls.decline': ['you', ...callers],
    'calls.hang-up': ['you', ...callers],
    'calls.listen': ['you'],
    'calls.read': ['you', ...callers],
    'calls.change': ['you', ...callers],
    'calls.connect': ['you', ...callers],
    'calls.disconnect': ['you', ...callers],

    'calls.ring': callers,
    'calls.brief': callers,
    'calls.list': callers,
    'calls.goodbye': ['calls'],
    'web.fetch': callers,
    'web.search': callers,
    'web.connection': ['you', ...callers],
    'web.connect': ['you', ...callers],
    'web.disconnect': ['you', ...callers],

    'mail.list': ['you', ...callers],
    'mail.read': callers,
    'mail.save-attachment': callers,
    'mail.send': callers,
    'mail.reply': callers,
    'mail.arrived': callers,
    'mail.forget': ['you', ...callers],
    'mail.connect': ['you', ...callers],
    'mail.disconnect': ['you', ...callers],
    'mail.read-mailbox': ['you', ...callers],
    'conversation.create': callers,
    'conversation.post-thread': callers,
    'conversation.list': ['you', ...callers],
    'conversation.find': ['you', ...callers],
    'conversation.history': callers,
    'conversation.change-own-model': callers,
    'conversation.add-agent-to-thread': callers,
    'conversation.remove-agent-from-thread': callers,
    'conversation.create-thread': ['you'],
    'conversation.send': ['you'],
    'conversation.read-thread': ['you'],
    'conversation.change-model': ['you'],
    'conversation.add-agent': ['you'],
    'conversation.remove-agent': ['you'],
    'conversation.read-removal-preview': ['you'],
    'conversation.read-wake-limit': ['you', ...callers],
    'conversation.set-wake-limit': ['you', ...callers],
    'conversation.post': ['you'],
    'conversation.read': ['you', 'reader'],
    'conversation.forget': ['you', ...callers],
    'conversation.retry': ['you'],
    'conversation.start-fresh': ['you', ...callers],
    'conversation.stop': ['you'],
    'conversation.schedule': ['you', ...ordinaryCallers],
    'conversation.list-schedules': ['you', ...ordinaryCallers],
    'conversation.edit-schedule': ['you', ...ordinaryCallers],
    'conversation.cancel-schedule': ['you', ...ordinaryCallers],
    'screens.remove': ['you', ...callers],
    'screens.forget-widget': ['you', ...callers],
    'skills.list': ['you', ...callers],
    'skills.open': ['you', ...callers],
    'skills.switch': ['you', ...callers],
    'skills.notices': ['you', ...callers],
    'memory.forget': ['you', ...callers, 'host'],
    'memory.list': ['you', ...callers],
    'memory.read-versions': ['you', ...callers],
    'memory.notices': ['you', ...callers],
    'memory.undo': ['you', ...callers],
    'moments.note': ['you', ...callers],
    'moments.remove-reflection': ['you', ...callers],
    'moments.find-items': ['you', ...callers],
    'moments.forget': ['you', ...callers],
    'instructions.list': ['you', ...callers],
    'instructions.preview': ['you'],
    'instructions.read': ['you', ...callers],
    'instructions.versions': ['you', ...callers],

    'instructions.render': ['you'],
    'instructions.render-reference': callers,

    // No starter rule allows it, so an edit that the assistant proposes asks you.
    'instructions.edit': ['you', ...callers],
    'reminders.forget': ['you', ...callers],
    'code.forget': ['you', ...callers],
    'code.read-sent': ['you', ...callers],
    'tasks.forget': ['you'],
    'tasks.read-wake-limit': ['you'],
    'tasks.set-wake-limit': ['you'],
    'kernel.answer': ['you', 'host'],
    'kernel.mark-seen': ['you'],
    'kernel.questions': ['you', ...callers, 'host'],
    'kernel.result': ['you', ...callers],
    'kernel.forget': ['you', ...callers],
    'kernel.actors': ['you', ...callers],
    'kernel.pause': ['you', ...callers, 'host'],
    'kernel.resume': ['you', ...callers, 'host'],
    'files.upload': ['you'],
    'files.open': ['you', ...callers],
    'files.list': ['you', ...callers],
    'health.read': ['you', ...callers],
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
