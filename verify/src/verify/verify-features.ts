// The features of nixie, each with the map that `references/feature-<name>.md` in the verify skill
// holds. The index lists the areas in the order their first feature appears here.
export const verifyFeatures = [
  { name: 'sign-in', summary: 'Enrol a browser with a code, and sign it in', area: 'Access' },
  { name: 'lock', summary: 'Lock a browser, and open it with a passkey', area: 'Access' },
  {
    name: 'locked-secrets',
    summary: 'Set up locks for secrets, and make a recovery code',
    area: 'Access',
  },
  { name: 'chat', summary: 'Send a message, and read the reply', area: 'Conversation' },
  { name: 'memory', summary: 'Read what memory cites, and browse memory', area: 'Conversation' },
  {
    name: 'instructions',
    summary: 'Write the persona, and change a prompt part by part',
    area: 'Conversation',
  },
  {
    name: 'skills',
    summary: 'Read, change, switch off and undo a skill',
    area: 'Conversation',
  },
  { name: 'notebook', summary: 'Browse, retire and forget notes', area: 'Conversation' },
  {
    name: 'reminders',
    summary: 'Set, change and forget a reminder, and see it come',
    area: 'Conversation',
  },
  {
    name: 'screens',
    summary: 'Sign a screen in with a code, and show something on it',
    area: 'Conversation',
  },
  {
    name: 'widgets',
    summary: 'Put widgets on a screen, tap one, and forget one',
    area: 'Conversation',
  },
  {
    name: 'approvals',
    summary: 'Approve a call that no rule allows, or see that nothing waits',
    area: 'Approvals',
  },
  {
    name: 'rules',
    summary: 'Read and change a rule, and approve a mandate with a condition',
    area: 'Approvals',
  },
  { name: 'tasks', summary: 'Create a task, read its report, and stop it', area: 'Work' },
  {
    name: 'triggers',
    summary: 'Start a task at a time, on a schedule or when it is quiet',
    area: 'Work',
  },
  { name: 'models', summary: 'Connect a model provider, and choose a model', area: 'Work' },
  { name: 'pause', summary: 'Pause nixie from any page, and resume it', area: 'Work' },
  {
    name: 'backups',
    summary: 'Hear when a backup fails or is late, and go back to an earlier hour',
    area: 'Work',
  },
  { name: 'failures', summary: 'See what keeps failing, and that it recovered', area: 'Work' },
  { name: 'code', summary: 'Run a program in a sandbox, and see its card', area: 'Work' },
  { name: 'files', summary: 'Open a file that a code run made, and forget it', area: 'Work' },
] as const;
