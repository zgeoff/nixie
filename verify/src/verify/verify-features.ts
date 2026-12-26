// The features of nixie, each with the map that `references/feature-<name>.md` in the verify skill
// holds. The index lists the areas in the order their first feature appears here.
export const verifyFeatures = [
  { name: 'sign-in', summary: 'Enrol a browser with a code, and sign it in', area: 'Access' },
  {
    name: 'devices',
    summary: 'See and sign out browsers, and add or remove a passkey',
    area: 'Access',
  },
  { name: 'lock', summary: 'Lock a browser, and open it with a passkey', area: 'Access' },
  {
    name: 'locked-secrets',
    summary: 'Lock an entry of the vault, and sign in with it once you tap',
    area: 'Vault',
  },
  {
    name: 'sign-in-to-account',
    summary: 'Add an account to the vault, and have the assistant sign in with it',
    area: 'Vault',
  },
  {
    name: 'sign-up-for-account',
    summary: 'Have the assistant open an account, with a password that nixie makes',
    area: 'Vault',
  },
  {
    name: 'pay-with-card',
    summary: 'Have the assistant pay at a checkout, and read what it spent',
    area: 'Vault',
  },
  { name: 'chat', summary: 'Send a message, and read the reply', area: 'Conversation' },
  {
    name: 'recordings',
    summary: 'Send a recording, and let the assistant ask about it',
    area: 'Conversation',
  },
  {
    name: 'mail',
    summary: 'Connect a mailbox, send a mail, and wake on its reply',
    area: 'Conversation',
  },
  {
    name: 'memory',
    summary: 'Save, find, correct and forget what nixie remembers',
    area: 'Conversation',
  },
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
  {
    name: 'notebook',
    summary: 'Read notes, open a private one, and forget one',
    area: 'Conversation',
  },
  {
    name: 'reminders',
    summary: 'Set, change and forget a reminder, and see it come',
    area: 'Conversation',
  },
  {
    name: 'calls',
    summary: 'Talk with the assistant on a call, and answer when it rings',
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
  { name: 'moments', summary: 'Keep a stretch, read it back, and forget it', area: 'Conversation' },
  {
    name: 'texts',
    summary: 'Connect a phone number, send a text, and wake on one',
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
  {
    name: 'tasks',
    summary: 'Create a task, answer its card, and see it ask, start another and report',
    area: 'Work',
  },
  {
    name: 'coding',
    summary: 'Connect a coding service, start or join a session, and hear what it says',
    area: 'Work',
  },
  {
    name: 'triggers',
    summary: 'Start a task at a time, on a schedule or when it is quiet',
    area: 'Work',
  },
  {
    name: 'activity',
    summary: 'Read why an action ran, forget it, and see what a long turn is doing',
    area: 'Work',
  },
  { name: 'models', summary: 'Connect a model provider, and choose a model', area: 'Work' },
  { name: 'servers', summary: 'Connect an outside tool server, and use its tools', area: 'Work' },
  { name: 'spending', summary: 'Read what paid tools and models cost', area: 'Work' },
  {
    name: 'notifications',
    summary: 'Tell a browser that something waits, and stay silent while you look',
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
  {
    name: 'backups',
    summary: 'Hear when a backup fails or is late, and go back to an earlier hour',
    area: 'Work',
  },
  { name: 'failures', summary: 'See what keeps failing, and that it recovered', area: 'Work' },
  {
    name: 'health',
    summary: 'See how the plan sign-ins and the backups stand, and which part is not ready',
    area: 'Work',
  },
  { name: 'code', summary: 'Run a program in a sandbox, and see its card', area: 'Work' },
  {
    name: 'computer',
    summary: "Watch the assistant's computer, take it over, and hand it back",
    area: 'Work',
  },
  { name: 'files', summary: 'Find, open, save and forget the files nixie keeps', area: 'Work' },
  {
    name: 'images',
    summary: 'Have a picture drawn or edited, and browse and forget the pictures',
    area: 'Work',
  },
] as const;
