import type { ToolWording } from '@heynixie/agent';

// How the assistant and its tasks read a tool whose own package can't name what its text needs, such
// as a tool of another feature.
export const TOOL_WORDING = {
  'kernel.withdraw': {
    description: [
      "Takes back a proposal of yours that still waits, so it leaves {{ owner.name }}'s list.",
      'Use it when a proposal no longer fits, such as after {{ owner.name }} changed the plan.',
      'It returns closed when the proposal was already answered, lapsed or withdrawn.',
      "You can't withdraw a proposal that another task made.",
    ].join(' '),
    alongside: {
      'tasks.questions': 'To find the ID of a proposal, use proposals_list.',
    },
    fields: {
      proposalID: "The proposal's ID, such as qst_7k2m, as the call that waits gave it.",
    },
  },
  'kernel.activity': {
    description: [
      'Lists the actions taken for {{ owner.name }}, a page at a time, each with a summary, who asked, why it was allowed or refused, what it read and how it ended.',
      'Use it when {{ owner.name }} asks what was done or why, so you answer from the record and not from what you remember.',
      'A summary is null when it was forgotten or is private.',
      'What {{ owner.name }} only looked at is left out.',
    ].join(' '),
    fields: {
      about:
        'Lists only the actions done for this one thing, such as a task, and those that read or drew on it.',
    },
    alongside: {
      'threads.read': 'To find what was said, use log_read.',
      'agent.read-results': 'To read what your own tools returned, use results_read.',
    },
  },
  'agent.read-results': {
    alongside: {
      'threads.read': 'To find what was said, use log_read.',
      'kernel.activity': 'To see what was done outside this thread, use actions_list.',
    },
  },
  'threads.read': {
    alongside: {
      'agent.read-results': 'To read again what your tools returned, use results_read.',
      'kernel.activity': 'To find what was done, use actions_list.',
    },
  },
  'reminders.set': {
    alongside: { 'threads.wait': 'For something that repeats, use triggers_set.' },
  },
  'reminders.list': {
    alongside: { 'threads.list-waits': 'For something that repeats, look in triggers_list.' },
  },
  'tasks.create': {
    alongside: {
      'reminders.set': 'For a note to {{ owner.name }} at a time, use reminders_set.',
    },
  },
  'tasks.list': {
    alongside: {
      'time.skip':
        'To skip or move the next time of a task that repeats, pass its triggerID to triggers_skip or triggers_postpone.',
    },
  },
  'threads.wait': {
    alongside: {
      'tasks.create': 'To start separate work each time instead, use tasks_create.',
    },
  },
  'threads.list-waits': {
    alongside: {
      'tasks.list': "The times that start a task aren't here; tasks_list shows them.",
    },
  },
  'threads.stop-wait': {
    alongside: { 'tasks.stop': 'To stop what starts a task, use tasks_stop.' },
  },
  'time.skip': {
    alongside: {
      'threads.list-waits': 'triggers_list gives the triggerID.',
      'tasks.list': 'For a task that repeats, tasks_list gives its triggerID.',
    },
  },
  'time.postpone': {
    alongside: {
      'threads.list-waits': 'triggers_list gives the triggerID.',
      'tasks.list': 'For a task that repeats, tasks_list gives its triggerID.',
      'reminders.reschedule': 'To move a one-time reminder, use reminders_reschedule.',
    },
  },
  'memory.recall': {
    alongside: { 'notebook.find': 'For your own longer thinking, use notebook_find.' },
  },
  'moments.keep': {
    alongside: {
      'threads.read':
        'To find the ID of a message that shows you none, such as your own, use log_read.',
      'kernel.activity': 'To find the ID of a tool use, use actions_list.',
    },
  },
  'moments.edit': {
    alongside: {
      'threads.read': 'To find the ID of a message, use log_read.',
      'kernel.activity': 'To find the ID of a tool use, use actions_list.',
    },
  },
  'moments.read': {
    alongside: {
      'kernel.activity':
        "To see what {{ owner.name }}'s rules decided about a tool use, pass its actionID to actions_list.",
    },
  },
  'moments.link': {
    alongside: { 'memory.recall': 'memory_recall shows the ID of an item.' },
  },
  'files.look': {
    alongside: {
      'code.send-file': 'To show a picture to {{ owner.name }}, use files_send.',
    },
  },
} as const satisfies Readonly<Record<string, ToolWording>>;
