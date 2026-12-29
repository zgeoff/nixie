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
const TRIGGERS = ['time.at', 'time.repeats', 'post.arrived'];
const WAITS = ['threads.wait', 'threads.list-waits', 'threads.stop-wait'];

// What each kind of thread may do, as the app's capabilities table says it.
export const COLUMNS = new Map([['conversation', [...WORK, ...TRIGGERS, ...WAITS]]]);
