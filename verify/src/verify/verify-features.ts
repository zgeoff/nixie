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
    name: 'approvals',
    summary: 'Approve a call that no rule allows, or see that nothing waits',
    area: 'Approvals',
  },
  {
    name: 'rules',
    summary: 'Read and change a rule, and approve a mandate with a condition',
    area: 'Approvals',
  },
  {
    name: 'places',
    summary: 'Mark a place known, block one, and answer a proposal',
    area: 'Approvals',
  },
  { name: 'tasks', summary: 'Create a task, read its report, and stop it', area: 'Work' },
  {
    name: 'triggers',
    summary: 'Start a task at a time, on a schedule or when it is quiet',
    area: 'Work',
  },
  { name: 'models', summary: 'Connect a model provider, and choose a model', area: 'Work' },
  {
    name: 'spending',
    summary: 'Read what tools and models cost, and set an allowance',
    area: 'Work',
  },
  {
    name: 'web',
    summary: 'Set the search key, search the web and read a page',
    area: 'Work',
  },
  {
    name: 'google',
    summary: 'Connect a Google account, and use its mail, calendar and files',
    area: 'Work',
  },
  { name: 'pause', summary: 'Pause nixie from any page, and resume it', area: 'Work' },
  { name: 'failures', summary: 'See what keeps failing, and that it recovered', area: 'Work' },
  { name: 'code', summary: 'Run a program in a sandbox, and see its card', area: 'Work' },
  { name: 'files', summary: 'Open a file that a code run made, and forget it', area: 'Work' },
] as const;
