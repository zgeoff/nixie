import type { ScriptedReply } from './types.ts';

// The scripted tools that no transcript holds until a search loads them.
const WAITING_TOOLS: ReadonlySet<string> = new Set([
  'backups_read',
  'backups_stage',
  'code_run',
  'conversation_forget',
  'files_send',
  'images_draw',
  'images_import',
  'images_name',
  'images_pin',
  'instructions_edit',
  'instructions_read',
  'memory_list_unused',
  'memory_move_topic',
  'moments_keep',
  'moments_read',
  'moments_reflect',
  'notebook_forget',
  'notebook_link',
  'notebook_retire',
  'places_propose',
  'recordings_ask',
  'reminders_edit',
  'reminders_skip',
  'reminders_snooze',
  'rules_change',
  'rules_propose_mandate',
  'skills_edit',
  'skills_retire',
  'skills_write',
  'tasks_change',
  'tasks_create',
  'tasks_end',
  'tasks_read',
  'tasks_runs',
  'tasks_stop',
  'texts_forget',
  'texts_list',
  'texts_read',
  'texts_send',
  'triggers_set',
  'triggers_stop',
]);

// The replies with a search before the first use of each tool that waits for one, as a real model has
// to make. A search of its name finds the tool first. The script named some tools itself, and each of
// those may wait too.
export function addToolSearches(
  named: readonly string[],
  replies: readonly ScriptedReply[],
): ScriptedReply[] {
  const waiting = new Set([...WAITING_TOOLS, ...named]);
  const searched = new Set<string>();

  return replies.flatMap((reply): ScriptedReply[] => {
    if (!('toolUse' in reply)) {
      return [reply];
    }

    const name = reply.toolUse.name;

    if (!waiting.has(name) || searched.has(name)) {
      return [reply];
    }

    searched.add(name);

    const search = {
      toolUse: { name: 'tool_search', input: { query: name, limit: 1 } },
      ...(reply.when === undefined ? {} : { when: reply.when }),
    };

    return [search, reply];
  });
}
