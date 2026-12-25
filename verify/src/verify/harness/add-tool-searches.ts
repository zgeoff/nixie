import type { ScriptedReply } from './types.ts';

// The scripted tools that no transcript holds until a search loads them.
const WAITING_TOOLS: ReadonlySet<string> = new Set([
  'backups_read',
  'backups_stage',
  'code_run',
  'files_send',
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
// named itself, as a real model has to make. A search of its name finds the tool first, apart from one
// of the computer's: another of them with a longer name can come before it.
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
    const isOfComputer = name.startsWith('computer_');

    if ((!waiting.has(name) && !isOfComputer) || searched.has(name)) {
      return [reply];
    }

    searched.add(name);

    const search = {
      toolUse: { name: 'tool_search', input: { query: name, limit: isOfComputer ? 5 : 1 } },
      ...(reply.when === undefined ? {} : { when: reply.when }),
    };

    return [search, reply];
  });
}
