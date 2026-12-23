import type { UnwrittenKinds } from './types.ts';

const NO_PART = 'the part of the story for its owner is not written yet';

// Remove a kind from here when a story part starts to write it.
export const UNWRITTEN_KINDS: UnwrittenKinds = {
  'agent.cursor':
    'only the import of a v1 store writes it, and the story starts from a new install',
  'backups.asked': NO_PART,
  'backups.checked': NO_PART,
  'backups.received': NO_PART,
  'backups.staged': NO_PART,
  'backups.withdrawn': NO_PART,
  'code.ran': NO_PART,
  'code.run-imported': NO_PART,
  'instructions.prompt-flagged': 'no operation, worker or import of instructions flags a prompt',
  'instructions.prompt-restored':
    'no operation, worker or import of instructions restores a prompt',
  'instructions.prompt-retired': 'no operation, worker or import of instructions retires a prompt',
  'kernel.action-edited': NO_PART,
  'kernel.answer-held': NO_PART,
  'kernel.held-answer-dropped': NO_PART,
  'kernel.let-through': NO_PART,
  'kernel.notice-dropped': NO_PART,
  'kernel.notice-waiting': NO_PART,
  'kernel.question-expired': NO_PART,
  'kernel.question-seen': NO_PART,
  'kernel.question-withdrawn': NO_PART,
  'kernel.restored': NO_PART,
  'kernel.send-answered': NO_PART,
  'kernel.send-attempt-started': NO_PART,
  'kernel.send-held': NO_PART,
  'kernel.send-outcome': NO_PART,
  'kernel.send-probed': NO_PART,
  'kernel.send-queued': NO_PART,
  'kernel.send-restored': NO_PART,
  'kernel.send-retry-scheduled': NO_PART,
  'kernel.send-unknown': NO_PART,
  'kernel.send-working': NO_PART,
  'kernel.worker-failed': NO_PART,
  'kernel.worker-failing': NO_PART,
  'kernel.worker-recovered': NO_PART,
  'notebook.note-flagged': 'no operation, worker or import of the notebook flags a note',
  'notebook.note-restored': 'no operation, worker or import of the notebook restores a note',
  'rules.rule-flagged': 'a rule has no flags, so nothing in nixie writes one',
  'skills.skill-flagged': 'no operation, worker or import of skills flags a skill',
  'tasks.tool-gone':
    'a task has to lose a tool it was given. The standard distribution installs no feature whose tools come and go while it runs, so only a release that drops a tool does that, and the story runs one release',
  'threads.action-counted':
    'no feature of the standard distribution limits how often a run may act',
  'threads.action-settled':
    'no feature of the standard distribution limits how often a run may act',
  'threads.dropped':
    'only a step that repeats an action after nixie was killed drops the late message of its result, and the story never kills nixie',
  'threads.heard': 'only a call hears the user speak, and the standard distribution has no calls',
  'threads.restored': 'the story restores no store from a copy',
  'threads.wait-broken':
    'only a release with other triggers, capabilities or match rules marks it, because the standard distribution changes none of them while it runs, and a task ends its wait before its thread ends',
  'threads.wait-gone':
    'only a release that no longer offers the trigger of a wait marks it, and the story runs one release',
  'timers.deferred':
    'only a feature that asks for another try as its time comes defers it, and no feature of the standard distribution asks',
  'timers.failed':
    'only a time whose feature throws, or whose commit fails, writes it, and nothing a user or the model does makes one of the standard distribution do so',
};
