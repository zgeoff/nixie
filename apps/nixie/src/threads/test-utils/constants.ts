import { toBroughtReach } from '@heynixie/kernel';

export const WORK = [
  'files.look',
  'yard.plant',
  'shed.order',
  'shed.paint',
  'threads.read',
  'time.now',
  'conversation.quiet',
];

// A letter stands for what comes from outside, as mail does.
export const TRIGGERS = ['time.at', 'time.repeats', 'post.arrived'];

const STEERS_TASKS = [
  'tasks.create',
  'tasks.change',
  'tasks.stop',
  'tasks.list',
  'tasks.read',
  'tasks.runs',
  'tasks.message',
  'tasks.questions',
];

const WAITS = ['threads.wait', 'threads.list-waits', 'threads.stop-wait'];

// What the servers that the user opens bring.
const SERVERS = toBroughtReach('market');

// What each kind of thread may do, as the app's capabilities table says it.
export const COLUMNS = new Map([
  ['conversation', [...WORK, ...TRIGGERS, ...WAITS, ...STEERS_TASKS]],
  [
    'tasks',
    [
      ...WORK,
      SERVERS,
      ...TRIGGERS,
      ...WAITS,
      'tasks.create',
      'tasks.stop',
      'tasks.list',
      'tasks.send',
      'tasks.end',
      'kernel.withdraw',
    ],
  ],
]);
