import type { ToolWording } from '@heynixie/agent';

const CHANGE_OF_MIND =
  'When you change your mind about an item, keep the argument in your notebook, linked to the item with supersedes or disputes. To link a note, use notebook_link.';

const MAIL_LINKS = {
  'web.fetch':
    'Each link in the text shows as an ID, such as [L12 · example.org/…]. To open it, pass that ID as linkID to web_fetch.',
  'computer.browser-open': 'Pass a link tag as linkID to computer_browser_open to open a new tab.',
  'computer.browser-navigate':
    'Pass a link tag as linkID to computer_browser_navigate to reuse an open tab.',
};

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
      'kernel.questions': 'To find the ID of a proposal, use proposals_list.',
    },
    fields: {
      proposalID: "The proposal's ID, such as qst_7k2m, as the call that waits gave it.",
    },
  },
  'kernel.activity': {
    description: [
      'Lists the actions taken for {{ owner.name }}, a page at a time, each with a summary where it has one, who asked, why it was allowed or refused, what it read and how it ended.',
      'Use it when {{ owner.name }} asks what was done or why, so you answer from the record and not from what you remember.',
      'The summary can be null, such as for an action that was denied or stopped, only read something or was forgotten.',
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
  'kernel.result': {
    alongside: { 'kernel.activity': 'Find the action ID with actions_list.' },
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
    alongside: {
      'tasks.create': 'For work at a time, use tasks_create.',
      'threads.wait': 'To hear of something that happens, use triggers_set.',
    },
  },
  'reminders.list': {
    alongside: { 'threads.list-waits': 'What you wait for with triggers_set is in triggers_list.' },
  },
  'tasks.create': {
    alongside: {
      'reminders.set': 'For a note to {{ owner.name }} at a time, use reminders_set.',
    },
  },
  'coding.start': {
    alongside: {
      'tasks.create':
        'For a task that starts sessions itself, name the host of each repository in the places of tasks_create, such as "repository-host code.example".',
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
      'reminders.set':
        'For a note that comes into the conversation at a time, to {{ owner.name }} or to yourself, once or on a repeat, use reminders_set.',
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
      'reminders.snooze': 'To move the next time of a reminder, use reminders_snooze.',
    },
  },
  'rules.propose-mandate': {
    alongside: {
      'memory.pin': [
        'For memory, an allow rule with effects covers a change only when they cover both the operation and whose facts it changes.',
        'The operations are memory.remember, memory.edit, memory.retire, memory.restore, memory.pin and memory.move-topic.',
        'Whose facts it changes is memory.change-owner, memory.change-shared or memory.change-self.',
        'A rule for memory.pin covers unpinning too: to allow one alone, check that isPinned is true for pinning, or false for unpinning.',
        'A check reads the fields that you give the memory tool, such as itemID or to.topic.',
        'For a memory tidy-up, propose one rule with memory.edit, memory.retire, memory.pin and each memory.change effect it needs.',
      ].join(' '),
    },
  },
  'rules.end-mandate': {
    alongside: {
      'rules.list-standing': 'rules_list gives the ID for each of the newest 50 mandates.',
      'rules.list':
        'For an older mandate, find the mandateID on one of its rules in rules_list_all.',
    },
  },
  'places.mark': {
    alongside: {
      'rules.propose-mandate': 'To allow a kind of action for a while, use rules_propose_mandate.',
    },
  },
  'memory.recall': {
    alongside: {
      'notebook.find': 'For your own longer thinking, use notebook_find.',
      'notebook.read':
        'An item shows up to 25 notes that link to it in linkedNotes; open one with notebook_read.',
      'moments.read':
        'linkedMoments holds up to 25 moments linked to an item; when the reason behind it matters, open one with moments_read.',
      'files.look':
        'When an item comes from a photo, use its file ID to open it with files_look. If the excerpt omits the ID, check the original message first.',
    },
  },
  'conversation.forget': {
    alongside: {
      'threads.read':
        'To find the ID of a message that shows you none, such as your own, use log_read.',
      'kernel.activity': 'To find the ID of a tool call, use actions_list.',
    },
  },
  'memory.edit': { alongside: { 'notebook.link': CHANGE_OF_MIND } },
  'memory.retire': { alongside: { 'notebook.link': CHANGE_OF_MIND } },
  'mail.read': {
    alongside: MAIL_LINKS,
  },
  'google.mail-read': { alongside: MAIL_LINKS },

  // The Gmail tools show only while an account may use them, and google_list_accounts always shows.
  'mail.list': {
    alongside: {
      'google.list-accounts':
        'For the mail of {{ owner.name }}, use the Gmail tools when you have them. google_list_accounts shows which accounts are connected.',
    },
  },
  'mail.send': {
    alongside: {
      'google.list-accounts':
        'To write from an address of {{ owner.name }}, use the Gmail tools when you have them. google_list_accounts shows which accounts are connected.',
    },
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
  'files.open': {
    alongside: {
      'code.run': 'To read another type of file, pass its fileID to code_run.',
    },
  },
  'models.connect': {
    alongside: {
      'models.read-sign-in':
        'For a plan sign-in, use models_read_sign_in to read the pairing code.',
    },
  },
  'vault.sign-in': {
    alongside: {
      'computer.browser-read':
        'computer_browser_read gives the view of the page and names the control that submits its form.',
      'computer.hand-over':
        'When the site asks for a code or a check that only a person can pass, use computer_hand_over.',
    },
  },
  'vault.sign-up': {
    alongside: {
      'computer.browser-fill': 'computer_browser_fill fills those other fields.',
      'computer.hand-over':
        'When the site asks for a check that only a person can pass, use computer_hand_over.',
    },
  },
} as const satisfies Readonly<Record<string, ToolWording>>;
