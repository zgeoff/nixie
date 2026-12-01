import type { ToolGroup } from './types';

const forgettingGroup: ToolGroup = {
  id: 'forgetting',
  names: ['forget.', 'log.forget', 'notebook.forget', 'phone.forget'],
  buildText: () =>
    'erase a message, a note or a text for good, and finish an erase that got stuck.',
};

// the groups the prompt shows before the MCP servers
const leading: readonly ToolGroup[] = [
  { id: 'computer', names: ['computer.'], buildText: () => 'your own desktop, browser and shell.' },
  {
    id: 'code',
    names: ['code.', 'file.send'],
    buildText: (ownerName) =>
      `run a short program in a sandbox, and give ${ownerName} a file it makes.`,
  },
  {
    id: 'mail',
    names: ['mail.'],
    buildText: () => 'your own email address, to read, send, and wake on email.',
  },
  { id: 'phone', names: ['phone.'], buildText: () => 'your own number, to read and send texts.' },
  {
    id: 'google',
    names: ['gmail.', 'calendar.', 'drive.'],
    buildText: (ownerName) => `${ownerName}'s Gmail, Calendar and Drive.`,
  },
  {
    id: 'devices',
    names: ['device.', 'devices.'],
    buildText: (ownerName) => `${ownerName}'s screens, to show things on.`,
  },
  {
    id: 'coding',
    names: ['coding.'],
    buildText: () => 'coding agents that work on a repository.',
  },
  { id: 'images', names: ['image.'], buildText: () => 'draw pictures and keep them.' },
];

// the groups the prompt shows after the MCP servers
const trailing: readonly ToolGroup[] = [
  {
    id: 'permissions',
    names: ['places.', 'proposals.', 'rules.', 'contacts.'],
    buildText: (ownerName) =>
      `ask ${ownerName} to let you do more, such as trust a website or allow a kind of action for a while.`,
  },
  forgettingGroup,
  {
    id: 'your prompts',
    names: ['prompt_read', 'prompt_write'],
    buildText: () => 'read the instructions nixie gives you.',
  },
];

// The groups that the prompt's placement lines cover. No line lists them, because the tools of the
// loaded list sit in them too; they only give a deferred tool its search hint.
const placed: readonly ToolGroup[] = [
  {
    id: 'memory',
    names: ['memory.'],
    buildText: () => 'store, change and retire the facts you keep in memory.',
  },
  {
    id: 'reminders',
    names: ['reminder.', 'reminders.'],
    buildText: () => 'set and change reminders for anything owed by a time.',
  },
  {
    id: 'skills',
    names: ['skill_write', 'skill_reload', 'skill_reload_all', 'skill_vendor'],
    buildText: () => 'write a procedure into a skill for a job.',
  },
  {
    id: 'moments',
    names: ['moment.'],
    buildText: () =>
      'keep a stretch of the conversation as a moment, to read its exact words later.',
  },
  {
    id: 'notebook',
    names: ['notebook.'],
    buildText: () => 'write notes for research, a long thought, or a page you work from.',
  },
  {
    id: 'tasks',
    names: ['task.', 'tasks.', 'worker.'],
    buildText: () => 'start a task for work that should run on its own, and manage your tasks.',
  },
];

// The forgetting group claims its tools first, because `phone.forget` also fits the phone group.
const claimOrder: readonly ToolGroup[] = [
  forgettingGroup,
  ...leading,
  ...trailing.filter((group) => group !== forgettingGroup),
  ...placed,
];

export const toolGroups = { leading, trailing, claimOrder } as const;
