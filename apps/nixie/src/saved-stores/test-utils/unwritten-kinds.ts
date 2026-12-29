import type { UnwrittenKinds } from './types.ts';

const ENDED_SIGN_IN = 'nixie drops the words of a sign-in in your browser as it ends';
const THREAD_UPGRADE = 'nixie writes this during conversion of an old installation';

// Remove a kind from here when a story part starts to write it.
export const UNWRITTEN_KINDS: UnwrittenKinds = {
  'agent.cursor': 'nixie reads this event from older stores and no longer writes it',
  'agent.limited':
    'only a request that ends after the run of its task is over writes it, and no part of the story ends a run while a request is under way',
  'agents.agent-flagged': 'no operation or worker flags an agent profile',
  'agents.agent-restored': 'no operation or worker restores an agent profile',
  'code.run-imported': 'nixie reads this event from older stores and no longer writes it',
  'conversation.history-imported': THREAD_UPGRADE,
  'conversation.history-referenced': THREAD_UPGRADE,
  'conversation.schedule-held':
    'only a schedule whose agent is unavailable when it comes due writes it, and retiring an agent cancels its schedules',
  'files.opened': 'nixie reads this event from older stores and no longer writes it',
  'instructions.prompt-flagged': 'no operation or worker flags a prompt',
  'instructions.prompt-restored': 'no operation or worker restores a prompt',
  'instructions.prompt-retired': 'no operation or worker retires a prompt',
  'kernel.notice-dropped':
    'only a notice whose action has no row is dropped, and nixie never removes the row of an action, even when it forgets the action',
  'kernel.notice-waiting':
    'only a thread that could not take a notice makes it wait, and the standard distribution takes each one at once unless a write fails',
  'kernel.send-held':
    'only a rule that changes while a send waits, or a send that asks you midway, writes it, and no part of the story does either',
  'kernel.send-restored':
    'only a restore of a store with an open send writes it, and the part that restores one has none',
  'kernel.send-working':
    'only a provider that says it is still at work writes it, and none in the story does',
  'mcp.call-asked':
    'only a call whose tool changed while it waited, or whose answer breaks the form of its tool, writes it, and no part of the story makes one',
  'models.connect-asked': 'the story asks no provider for a code to sign in with',
  'models.connect-failed': 'the story asks no provider for a code to sign in with',
  'models.connect-started': 'the story asks no provider for a code to sign in with',
  'models.copy-dropped': 'the story sets no folder for copies of requests, so nixie keeps none',
  'models.copy-kept': 'the story sets no folder for copies of requests, so nixie keeps none',
  'models.copy-removed': 'the story sets no folder for copies of requests, so nixie keeps none',
  'models.copy-staged': 'the story sets no folder for copies of requests, so nixie keeps none',
  'models.key-refused': 'the story sends no model request that a provider could refuse',
  'models.key-taken': 'nixie reads this event from older stores and no longer writes it',
  'moments.moment-flagged': 'no operation or worker flags a moment',
  'notebook.note-flagged': 'no operation or worker flags a note',
  'notebook.private-opened': 'nixie reads this event from older stores and no longer writes it',
  'notifications.message-deferred':
    'the push service in the story accepts each message at once, so no retry falls in quiet hours',
  'notifications.turned-off':
    'nixie forgets a browser in the write that turns it off, and a forgotten event has no shape',
  'reminders.destination-imported': THREAD_UPGRADE,
  'reminders.held':
    'only a reminder whose thread is unavailable when it comes due writes it, and no operation removes a thread',
  'rules.rule-archived': THREAD_UPGRADE,
  'rules.rule-flagged': 'a rule has no flags, so nothing in nixie writes one',
  'screens.package-added': 'the story adds no package, because its network answers no registry',
  'screens.widget-flagged': 'no operation or worker flags a widget',
  'secrets.sign-in-ended': ENDED_SIGN_IN,
  'secrets.sign-in-sent': ENDED_SIGN_IN,
  'skills.skill-flagged': 'no operation or worker flags a skill',
  'spending.rate-read': 'the settings of the story name no second currency, so nixie reads no rate',
  'tasks.model-taken':
    'only a run whose model has gone writes it, and the story takes no model away',
  'tasks.tool-gone':
    'only a task that loses a tool it was given writes it, and the story gives no task a tool that goes',
  'threads.action-counted':
    'no feature of the standard distribution limits how often a run may act',
  'threads.action-settled':
    'no feature of the standard distribution limits how often a run may act',
  'threads.dropped':
    'only a step that was cut off and repeats its action drops the late message of the result, and no part of the story cuts a step there',
  'threads.inbox-imported': THREAD_UPGRADE,
  'threads.wait-broken':
    'only a release with other triggers, capabilities or match rules marks it, because the standard distribution changes none of them while it runs, and a task ends its wait before its thread ends',
  'threads.wait-gone':
    'only a release that no longer offers the trigger of a wait marks it, and the story runs one release',
  'threads.wait-imported': THREAD_UPGRADE,
  'timers.deferred':
    'only a feature that asks for another try as its time comes defers it, and no feature of the standard distribution asks',
  'timers.failed':
    'only a time whose feature throws, or whose commit fails, writes it, and nothing a user or the model does makes one of the standard distribution do so',
};
