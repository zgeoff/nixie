import type { UnwrittenKinds } from './types.ts';

const NO_SEND =
  'only a send that ends badly, or that a restart or a restored backup finds under way, writes it, and each send of the story, a push to a browser included, is answered at its first try';

const NO_BROWSER_SIGN_IN = 'no feature of the standard distribution signs in through your browser';

// Remove a kind from here when a story part starts to write it.
export const UNWRITTEN_KINDS: UnwrittenKinds = {
  'agent.ask-ended': 'no feature of the story asks a model a question yet',
  'agent.ask-started': 'no feature of the story asks a model a question yet',
  'agent.cursor': 'only the one-time import writes it, and the story starts from a new install',
  'agent.limited':
    'only a request that ends after the run of its task is over writes it, and no part of the story ends a run while a request is under way',
  'code.run-imported':
    'only the one-time import writes it, straight into the log, and no operation or worker of a running nixie does',
  'computer.site-noted':
    'only a feature that signs in for the user notes a site, and the standard distribution has none yet',
  'instructions.prompt-flagged': 'no operation, worker or import of instructions flags a prompt',
  'instructions.prompt-restored':
    'no operation, worker or import of instructions restores a prompt',
  'instructions.prompt-retired': 'no operation, worker or import of instructions retires a prompt',
  'kernel.notice-dropped':
    'only a notice whose action has no row is dropped, and nixie never removes the row of an action, even when it forgets the action',
  'kernel.notice-waiting':
    'only a thread that could not take a notice makes it wait, and the standard distribution takes each one at once unless a write fails',
  'kernel.send-answered': NO_SEND,
  'kernel.send-held': NO_SEND,
  'kernel.send-probed': NO_SEND,
  'kernel.send-restored': NO_SEND,
  'kernel.send-retry-scheduled': NO_SEND,
  'kernel.send-unknown': NO_SEND,
  'kernel.send-working': NO_SEND,
  'models.connect-asked': 'the story asks no provider for a code to sign in with',
  'models.connect-failed': 'the story asks no provider for a code to sign in with',
  'models.connect-started': 'the story asks no provider for a code to sign in with',
  'models.copy-dropped': 'the story sets no folder for copies of requests, so nixie keeps none',
  'models.copy-kept': 'the story sets no folder for copies of requests, so nixie keeps none',
  'models.copy-removed': 'the story sets no folder for copies of requests, so nixie keeps none',
  'models.copy-staged': 'the story sets no folder for copies of requests, so nixie keeps none',
  'models.key-refused': 'the story sends no model request that a provider could refuse',
  'models.key-taken': 'the story sets up no key file',
  'notebook.note-flagged': 'no operation, worker or import of the notebook flags a note',
  'notifications.ring-asked':
    'only a call rings your browsers, and the standard distribution has no calls',
  'notifications.turned-off':
    'nixie forgets a browser in the write that turns it off, and a forgotten event has no shape',
  'rules.rule-flagged': 'a rule has no flags, so nothing in nixie writes one',
  'screens.package-added': 'the story adds no package, because its network answers no registry',
  'screens.widget-flagged': 'no operation, worker or import of screens flags a widget',
  'secrets.sign-in-asked': NO_BROWSER_SIGN_IN,
  'secrets.sign-in-ended': NO_BROWSER_SIGN_IN,
  'secrets.sign-in-sent': NO_BROWSER_SIGN_IN,
  'secrets.trouble-changed': NO_BROWSER_SIGN_IN,
  'skills.skill-flagged': 'no operation, worker or import of skills flags a skill',
  'spending.rate-read': 'the settings of the story name no second currency, so nixie reads no rate',
  'tasks.model-taken':
    'only a run whose model has gone writes it, and the story takes no model away',
  'tasks.tool-gone':
    'a task has to lose a tool it was given. The standard distribution installs no feature whose tools come and go while it runs, so only a release that drops a tool does that, and the story runs one release',
  'threads.action-counted':
    'no feature of the standard distribution limits how often a run may act',
  'threads.action-settled':
    'no feature of the standard distribution limits how often a run may act',
  'threads.dropped':
    'only a step that was cut off and repeats its action drops the late message of the result, and no part of the story cuts a step there',
  'threads.heard': 'only a call hears the user speak, and the standard distribution has no calls',
  'threads.wait-broken':
    'only a release with other triggers, capabilities or match rules marks it, because the standard distribution changes none of them while it runs, and a task ends its wait before its thread ends',
  'threads.wait-gone':
    'only a release that no longer offers the trigger of a wait marks it, and the story runs one release',
  'threads.wait-until-set':
    'only a feature that waits for a reply for whoever asked it to act gives such a wait its end, and the standard distribution has none. A wait that ends while its source is left out is given one too, and the story runs one release',
  'timers.deferred':
    'only a feature that asks for another try as its time comes defers it, and no feature of the standard distribution asks',
  'timers.failed':
    'only a time whose feature throws, or whose commit fails, writes it, and nothing a user or the model does makes one of the standard distribution do so',
};
