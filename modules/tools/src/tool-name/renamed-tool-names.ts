import { toSDKToolName } from './to-sdk-tool-name';

// The tools that an earlier release registered under another name, each by its old name. A form
// that still names an old name reaches the tool through this map. The migration that rewrites the
// stored forms holds its own copy, so a later change here never changes it.
export const renamedToolNames: ReadonlyMap<string, string> = new Map([
  ['skill_read', 'skill.read'],
  ['skill_write', 'skill.write'],
  ['skill_reload', 'skill.reload'],
  ['skill_reload_all', 'skill.reload_all'],
  ['skill_vendor', 'skill.vendor'],
  ['prompt_read', 'prompt.read'],
  ['prompt_write', 'prompt.edit'],
  ['prompt.write', 'prompt.edit'],
  ['web_fetch', 'web.fetch'],
  ['search', 'web.search'],
  ['listen', 'audio.listen'],
  ['device.addPackage', 'device.add_package'],
  ['device.sendToPage', 'device.send_to_page'],
  ['device.setIdle', 'device.set_idle'],
  ['tasks.list', 'task.list'],
  ['tasks.runs', 'task.list_runs'],
  ['tasks.definitions', 'task.list_definitions'],
  ['reminders.list', 'reminder.list'],
  ['devices.list', 'device.list'],
  ['devices.watch', 'device.watch'],
  ['proposals.pending', 'proposal.list_pending'],
  ['proposals.withdraw', 'proposal.withdraw'],
  ['places.list', 'place.list'],
  ['places.narrow', 'place.narrow'],
  ['places.propose', 'place.propose'],
  ['contacts.mark_known', 'contact.mark_known'],
  ['rules.list', 'rule.list'],
  ['rules.propose_mandate', 'rule.propose_mandate'],
  ['memory.usage', 'memory.list_unused'],
  ['memory.fold', 'memory.set_fold'],
  ['device.layouts', 'device.list_layouts'],
  ['mcp.servers', 'mcp.list_servers'],
  ['notebook.history', 'notebook.read_history'],
  ['coding.sessions', 'coding.list_sessions'],
  ['log.forget', 'forget.message'],
  ['forget.stuck', 'forget.list_stuck'],
]);

const sdkPrefix = 'mcp__nixie__';

// The name that replaced an old tool name, or null for a name that no release renamed. The name may
// carry a `/variant` suffix, which stays, or be the SDK form of the old name.
export function findRenamedToolName(name: string): string | null {
  const slash = name.indexOf('/');
  const base = slash === -1 ? name : name.slice(0, slash);
  const variant = slash === -1 ? '' : name.slice(slash);
  const renamed = renamedToolNames.get(base) ?? findRenamedSDKName(base);

  return renamed === null || `${renamed}${variant}` === name ? null : `${renamed}${variant}`;
}

function findRenamedSDKName(name: string): string | null {
  if (!name.startsWith(sdkPrefix)) {
    return null;
  }

  for (const [old, current] of renamedToolNames) {
    if (toSDKToolName(old) === name) {
      return toSDKToolName(current);
    }
  }

  return null;
}
