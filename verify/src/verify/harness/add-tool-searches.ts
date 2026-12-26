import type { ScriptedReply } from './types.ts';

// The scripted tools that no transcript holds until a search loads them.
const WAITING_TOOLS: ReadonlySet<string> = new Set([
  'backups_read',
  'backups_stage',
  'calendar_create_event',
  'calls_brief',
  'calls_ring',
  'code_run',
  'conversation_forget',
  'drive_create',
  'files_send',
  'gmail_reply',
  'gmail_search',
  'google_list_accounts',
  'images_draw',
  'images_import',
  'images_name',
  'images_pin',
  'memory_list_unused',
  'memory_move_topic',
  'instructions_edit',
  'instructions_read',
  'moments_keep',
  'moments_read',
  'moments_reflect',
  'notebook_forget',
  'notebook_link',
  'notebook_retire',
  'recordings_ask',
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
  'tasks_change',
  'tasks_create',
  'tasks_end',
  'tasks_read',
  'tasks_runs',
  'tasks_stop',
  'triggers_set',
  'triggers_stop',
]);

// The replies with a search before the first use of each tool that waits for one, or that the script
// named and may wait too, as a real model has to make. Another tool can match a name better, as
// screens_list_layouts does screens_list, so the search sets no limit and loads the best few.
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
    const isOnPage = name.startsWith('computer_') || name.startsWith('vault_');

    if ((!waiting.has(name) && !isOnPage) || searched.has(name)) {
      return [reply];
    }

    searched.add(name);

    const search = {
      toolUse: { name: 'tool_search', input: { query: name } },
      ...(reply.when === undefined ? {} : { when: reply.when }),
    };

    return [search, reply];
  });
}
