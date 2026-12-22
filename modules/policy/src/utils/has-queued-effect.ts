import type { Effect } from '../types';

const queuedEffects: ReadonlySet<Effect> = new Set([
  'write',
  'delete',
  'send',
  'spend',
  'sign_in',
  'account_origin',
  'account_create',
  'device',
  'computer_run',
  'install_package',
]);

// These built-ins finish their work in the calling step, including after approval.
// An additional queued effect still requires the queue. MCP tools get no name exemption.
const directWrites: ReadonlySet<string> = new Set([
  'call.hang_up',
  'call.ring',
  'coding.message',
  'coding.steer',
  'computer.browser_close',
  'computer.export_file',
  'computer.handover',
  'computer.handover_cancel',
  'computer.write_file',
  'device.layout',
  'device.layout_restore',
  'device.layout_save',
  'device.preview',
  'device.region',
  'device.set_idle',
  'device.show',
  'file.send',
  'image.import',
  'image.name',
  'image.pin',
  'image.unpin',
  'notebook.edit',
  'notebook.edit_checklist',
  'notebook.link',
  'notebook.retire',
  'notebook.unlink',
  'notebook.unretire',
  'notebook.write',
  'prompt.edit',
  'proposal.withdraw',
  'rule.propose_mandate',
  'skill.edit',
  'skill.retire',
  'skill.write',
  'task.close',
  'task.message',
  'task.report',
  'task.start',
  'task.start/sandbox',
  'turn.end_silently',
  'wallet.cancel',
  'widget.edit',
  'widget.instantiate',
  'widget.publish',
  'widget.retire',
  'widget.send',
  'widget.set_inputs',
  'widget.write',
]);

const directDeletes: ReadonlySet<string> = new Set([
  'device.layout_remove',
  'forget.retry',
  'notebook.forget',
  'phone.forget',
]);

export function hasQueuedEffect(effects: readonly Effect[], tool?: string): boolean {
  return effects.some((effect) => {
    if (tool !== undefined && effect === 'write' && directWrites.has(tool)) {
      return false;
    }

    if (tool !== undefined && effect === 'delete' && directDeletes.has(tool)) {
      return false;
    }

    return queuedEffects.has(effect);
  });
}
