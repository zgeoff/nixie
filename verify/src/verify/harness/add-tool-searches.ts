import type { ScriptedReply } from './types.ts';

// The scripted tools that no transcript holds until a search loads them.
const WAITING_TOOLS: ReadonlySet<string> = new Set([
  'backups_read',
  'backups_stage',
  'calendar_create_event',
  'code_run',
  'drive_create',
  'files_send',
  'gmail_reply',
  'gmail_search',
  'google_list_accounts',
  'memory_list_unused',
  'memory_move_topic',
  'instructions_edit',
  'instructions_read',
  'notebook_forget',
  'notebook_link',
  'notebook_retire',
  'places_block',
  'places_propose',
  'places_propose_contact',
  'places_remove',
  'reminders_edit',
  'reminders_skip',
  'reminders_snooze',
  'rules_change',
  'rules_propose_mandate',
  'skills_edit',
  'skills_retire',
  'skills_write',
  'tasks_create',
  'triggers_set',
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
