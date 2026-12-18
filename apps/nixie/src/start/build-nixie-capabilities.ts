import { defineCapabilities } from '@heynixie/kernel';
import type { NixieOperations } from './build-nixie-features.ts';

export interface NixieCapabilitiesOptions {
  // Whether a code runner is set. Without one, no thread may ask for a code run.
  readonly hasCode: boolean;
}

// Who may ask for each operation. The columns are you, the host command, sign-in, each kind of
// thread by its feature's name, and context, for the reads nixie makes as a turn begins. The order
// of the rows is the order of the model's tools.
export function buildNixieCapabilities(options: NixieCapabilitiesOptions) {
  const threads = ['conversation', 'tasks'] as const;
  const coders = options.hasCode ? threads : [];

  return defineCapabilities<NixieOperations>()({
    'notebook.write': ['you', ...threads],
    'notebook.edit': ['you', ...threads],
    'notebook.read': ['you', ...threads],
    'notebook.list': ['you', ...threads],
    'notebook.find': ['you', ...threads],
    'notebook.link': ['you', ...threads],
    'notebook.retire': ['you', ...threads],
    'notebook.forget': ['you', ...threads],
    'skills.read': ['you', ...threads],
    'skills.write': ['you', ...threads],
    'skills.edit': ['you', ...threads],
    'skills.retire': ['you', ...threads],
    'time.now': ['you', ...threads],
    'reminders.set': ['you', ...threads],
    'reminders.list': ['you', ...threads],
    'reminders.reschedule': ['you', ...threads],
    'reminders.cancel': ['you', ...threads],
    'memory.remember': ['you', ...threads],
    'memory.edit': ['you', ...threads],
    'memory.recall': ['you', ...threads],
    'memory.retire': ['you', ...threads],
    'memory.restore': ['you', ...threads],
    'memory.pin': ['you', ...threads],
    'code.run': ['you', ...coders],
    'code.send-file': ['you', ...coders],
    'tasks.start': ['you', 'conversation'],
    'tasks.list': ['you', 'conversation'],
    'tasks.stop': ['you', 'conversation'],
    'tasks.schedule': ['you', 'conversation'],
    'tasks.jobs': ['you', 'conversation'],
    'tasks.unschedule': ['you', 'conversation'],
    'tasks.message': ['you', 'conversation'],

    // It shares its tool name with tasks.message, so only a task holds it.
    'tasks.send': ['tasks'],

    'memory.context': ['you', 'context'],

    'agent.interrupt': ['you'],
    'agent.transcript': ['you'],
    'code.forget': ['you'],
    'code.read-file': ['you'],
    'conversation.forget': ['you'],
    'conversation.post': ['you'],
    'conversation.read': ['you'],
    'devices.issue-code': ['you'],
    'devices.list': ['you'],
    'devices.revoke': ['you'],
    'devices.sign-out': ['you'],
    'instructions.change': ['you'],
    'instructions.read': ['you'],
    'memory.forget': ['you'],
    'memory.notices': ['you'],
    'memory.undo': ['you'],
    'models.read': ['you'],
    'models.remove-profile': ['you'],
    'models.set-profile': ['you'],
    'models.set-roles': ['you'],
    'models.sign-in': ['you'],
    'notebook.versions': ['you'],
    'reminders.forget': ['you'],
    'rules.change': ['you'],
    'rules.history': ['you'],
    'rules.list': ['you'],
    'rules.propose-job': ['you'],
    'rules.test': ['you'],
    'skills.list': ['you'],
    'tasks.forget': ['you'],
    'tasks.forget-job': ['you'],
    'tasks.limits': ['you'],
    'tasks.raise-limits': ['you'],
    'tasks.set-limits': ['you'],
    'threads.read': ['you'],

    'kernel.activity': ['you'],
    'kernel.actors': ['you'],
    'kernel.answer': ['you'],
    'kernel.forget': ['you'],
    'kernel.pause': ['you'],
    'kernel.questions': ['you'],
    'kernel.result': ['you'],
    'kernel.resume': ['you'],
    'kernel.status': ['you'],
    'kernel.withdraw': ['you'],

    // The codes that sign a device in while nobody can.
    'devices.issue-operator-code': ['host'],

    // Never reached by a signed-in client.
    'devices.enrol': ['sign-in'],
    'devices.check': ['sign-in'],
  });
}
