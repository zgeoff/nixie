import { buildFeatureFiles } from './build-feature-files';

// The features that use a device, a second client, the assistant's own mailbox or Gmail, which the
// registry lists after the others. `device-layout` comes last of all: enrolling a device replaces
// the browser's session, so no journey can run after it.
export const lastFeatures = [
  {
    name: 'job-skills',
    summary: 'Give a job its skills',
    ...buildFeatureFiles('job-skills'),
  },
  {
    name: 'task-skills',
    summary: 'Start a task with a skill',
    ...buildFeatureFiles('task-skills'),
  },
  {
    name: 'calls-off',
    summary: 'Turn calls off',
    ...buildFeatureFiles('calls-off'),
  },
  {
    name: 'devices-off',
    summary: 'Turn devices off',
    ...buildFeatureFiles('devices-off'),
  },
  {
    name: 'mcp-off',
    summary: 'Turn MCP off',
    ...buildFeatureFiles('mcp-off'),
  },
  {
    name: 'coding-off',
    summary: 'Turn coding off',
    ...buildFeatureFiles('coding-off'),
  },
  {
    name: 'mail-off',
    summary: 'Turn mail off',
    ...buildFeatureFiles('mail-off'),
  },
  {
    name: 'search-images-off',
    summary: 'Turn search and images off',
    ...buildFeatureFiles('search-images-off'),
  },
  {
    name: 'spend-off',
    summary: 'Turn spending off',
    ...buildFeatureFiles('spend-off'),
  },
  {
    name: 'spend-routes',
    summary: "Read each route's counts",
    ...buildFeatureFiles('spend-routes'),
  },
  {
    name: 'device-in-browser',
    summary: "Open the browser's own device full screen",
    ...buildFeatureFiles('device-in-browser'),
  },
  {
    name: 'device-view',
    summary: "Open the browser's own device",
    ...buildFeatureFiles('device-view'),
  },
  {
    name: 'live-updates',
    summary: 'Pause from the host, see it',
    ...buildFeatureFiles('live-updates'),
  },
  {
    name: 'device-screen',
    summary: 'Enrol a device and see a picture on it',
    ...buildFeatureFiles('device-screen'),
  },
  {
    name: 'mail-wake',
    summary: 'Mail wakes the chat',
    ...buildFeatureFiles('mail-wake'),
  },
  {
    name: 'phone-text',
    summary: 'A text wakes the chat',
    ...buildFeatureFiles('phone-text'),
  },
  {
    name: 'gmail-tools',
    summary: 'Read a mail, approve a reply',
    ...buildFeatureFiles('gmail-tools'),
  },
  {
    name: 'gmail-wake',
    summary: 'A matching Gmail mail wakes the chat',
    ...buildFeatureFiles('gmail-wake'),
  },
  {
    name: 'calendar-tools',
    summary: 'Read the calendar, approve an invite',
    ...buildFeatureFiles('calendar-tools'),
  },
  {
    name: 'drive-tools',
    summary: 'Search and create files',
    ...buildFeatureFiles('drive-tools'),
  },
  {
    name: 'conversation-reset',
    summary: 'Reset the conversation from the host',
    ...buildFeatureFiles('conversation-reset'),
  },
  {
    name: 'device-layout',
    summary: 'Lay out a screen in regions',
    ...buildFeatureFiles('device-layout'),
  },
] as const;
