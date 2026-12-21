import { defineCapabilities } from '@heynixie/kernel';
import type { AnyFeature } from '@heynixie/kernel';
import type { NixieOperations } from './build-nixie-features.ts';

export interface NixieCapabilitiesOptions {
  // Whether a code runner is set. Without one, no thread may ask for a code run.
  readonly hasCode: boolean;

  // The features built before the table, whose usableBy says who may use what each one brings.
  readonly features: readonly AnyFeature[];

  // Rows for the operations of a feature a test adds to the plan, after the table's own.
  readonly addedRows?: Readonly<Record<string, readonly string[]>>;
}

export type NixieCapabilities = ReturnType<typeof buildNixieTable>;

// Who may ask for each operation. The columns are you, each kind of thread by its feature's name,
// the host command, sign-in, and context, for the reads nixie makes as a turn begins. The order of
// the rows is the order of the model's tools.
export function buildNixieCapabilities(options: NixieCapabilitiesOptions): NixieCapabilities {
  const table = buildNixieTable(options);

  return options.addedRows === undefined ? table : addRows(table, options.addedRows);
}

function buildNixieTable(options: NixieCapabilitiesOptions) {
  const threads = ['conversation', 'tasks'] as const;
  const coders = options.hasCode ? threads : [];

  return defineCapabilities<NixieOperations>(options.features)({
    'notebook.write': ['you', ...threads],
    'notebook.edit': ['you', ...threads],
    'notebook.read': ['you', ...threads],
    'notebook.versions': ['you', ...threads],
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
    'tasks.questions': ['you', 'conversation'],

    // It shares its tool name with tasks.message, so only a task holds it.
    'tasks.send': ['tasks'],

    // Only the asker takes a question back, and your own action never asks; you reject instead.
    'kernel.withdraw': threads,

    // What nixie did and why. A result's value stays yours.
    'kernel.activity': ['you', 'conversation'],

    // Only the conversation proposes a mandate.
    'rules.list-standing': ['you', 'conversation'],
    'rules.propose-mandate': ['you', 'conversation'],

    // The memory each turn starts with, which no model sees as a tool.
    'memory.context': ['you', 'context'],

    'agent.interrupt': ['you'],
    'agent.transcript': ['you'],
    'rules.list': ['you'],
    'rules.history': ['you'],
    'rules.change': ['you'],
    'rules.propose-job': ['you'],
    'rules.test': ['you'],
    'devices.issue-code': ['you'],
    'devices.list': ['you'],
    'devices.revoke': ['you'],
    'devices.sign-out': ['you'],
    'models.read': ['you'],
    'models.set-profile': ['you'],
    'models.remove-profile': ['you'],
    'models.set-roles': ['you'],
    'conversation.post': ['you'],
    'conversation.read': ['you'],
    'conversation.forget': ['you'],
    'skills.list': ['you'],
    'memory.forget': ['you'],
    'memory.notices': ['you'],
    'memory.undo': ['you'],
    'instructions.read': ['you'],
    'instructions.change': ['you'],
    'reminders.forget': ['you'],
    'code.read-file': ['you'],
    'code.forget': ['you'],
    'tasks.forget': ['you'],
    'tasks.forget-job': ['you'],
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
    'kernel.status': ['you'],
    'files.upload': ['you'],
    'files.open': ['you'],

    // The codes that sign a device in while nobody can.
    'devices.issue-operator-code': ['host'],

    // Never reached by a signed-in client.
    'devices.enrol': ['sign-in'],
    'devices.check': ['sign-in'],
  });
}

// The table with a test's rows after its own, so the start finds a row for each operation of the
// feature the test adds, and each kind of thread it names reaches them.
function addRows(
  table: NixieCapabilities,
  added: Readonly<Record<string, readonly string[]>>,
): NixieCapabilities {
  const names = Object.keys(added);

  return {
    ...table,
    rows: [...table.rows, ...names],
    callers: [...new Set([...table.callers, ...Object.values(added).flat()])],
    forKind: (kind) => [
      ...table.forKind(kind),
      ...names.filter((name) => added[name]?.includes(kind) === true),
    ],
  };
}
