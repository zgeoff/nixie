import { v1Calls } from '@heynixie/v1-calls';
import { v1Code } from '@heynixie/v1-code';
import { v1Coding } from '@heynixie/v1-coding';
import { v1Conversation } from '@heynixie/v1-conversation';
import { v1Definitions } from '@heynixie/v1-definitions';
import { v1Devices } from '@heynixie/v1-devices';
import { V1_GOOGLE_TOOL_NAMES, v1Google } from '@heynixie/v1-google';
import { v1Images } from '@heynixie/v1-images';
import { v1Loop } from '@heynixie/v1-loop';
import { v1Mail } from '@heynixie/v1-mail';
import { v1MCP } from '@heynixie/v1-mcp';
import { v1Memory } from '@heynixie/v1-memory';
import { v1Models } from '@heynixie/v1-models';
import { v1Moments } from '@heynixie/v1-moments';
import { v1Notebook } from '@heynixie/v1-notebook';
import { v1Places } from '@heynixie/v1-places';
import { v1Reminders } from '@heynixie/v1-reminders';
import { v1Rules } from '@heynixie/v1-rules';
import { v1Screens } from '@heynixie/v1-screens';
import { v1Spending } from '@heynixie/v1-spending';
import { V1_TOOL_NAMES, v1Tasks } from '@heynixie/v1-tasks';
import { v1Texts } from '@heynixie/v1-texts';
import { v1Vault } from '@heynixie/v1-vault';
import { v1Wallet } from '@heynixie/v1-wallet';
import { collectToolRenames } from './collect-tool-renames.ts';
import type { V1Importer } from './types.ts';

// Every area's importer, in the order they run. The models and the definitions come before the
// tasks, so a task gets its v1 model and skills.
export const V1_IMPORTERS: readonly V1Importer[] = [
  {
    features: ['conversation'],
    held: {
      records:
        "thread = 'conversation' AND kind IN ('owner_message', 'model.reply', 'task_message')",
    },
    build: () => v1Conversation(),
  },
  {
    features: ['agent'],
    held: {
      records: `thread = 'conversation' AND (
        kind IN ('owner_message', 'task_message', 'model.session_summarized')
        OR (kind = 'model.reply' AND sequence NOT IN (
          SELECT json_extract(payload, '$.replySequence') FROM records
          WHERE thread = 'conversation' AND kind = 'model.reply_voided'
            AND json_type(payload, '$.replySequence') IN ('integer', 'real')
        ))
      )`,
    },
    build: () => v1Loop(),
  },
  { features: ['devices'], build: () => v1Devices() },
  { features: ['vault'], build: () => v1Vault() },
  { features: ['wallet'], build: () => v1Wallet() },
  { features: ['memory'], build: () => v1Memory() },
  { features: ['moments'], build: () => v1Moments() },
  { features: ['notebook'], build: () => v1Notebook() },
  {
    features: ['reminders'],
    build: (context) =>
      v1Reminders({
        ownerZone: context.settings.ownerZone,
        readNowMs: context.clock.now,
        carryAfterMs: (afterMs) => {
          const carried = afterMs === null ? null : { afterMs, taskID: null };

          context.carryTask(carried);
        },
      }),
  },
  {
    features: ['places'],

    // A block can stand in these two rules alone.
    held: {
      rules: "rule_id IN ('place-blocked', 'place-blocked-personal') AND rule_hash IS NOT NULL",
    },
    build: () => v1Places(),
  },
  { features: ['mail'], build: () => v1Mail() },
  { features: ['texts'], build: () => v1Texts() },
  { features: ['google'], build: (context) => v1Google({ onAccounts: context.onAccounts }) },
  {
    features: ['models'],
    build: (context) => v1Models({ v1ConfigFile: context.settings.v1ConfigFile }),
  },
  {
    features: ['instructions', 'skills'],
    build: (context) => v1Definitions({ definitionsDir: context.settings.definitionsDir }),
  },
  { features: [], build: () => v1Spending() },
  {
    features: ['calls'],
    build: (context) =>
      v1Calls({
        v1ConfigFile: context.settings.v1ConfigFile,
        definitionsDir: context.settings.definitionsDir,
      }),
  },
  {
    features: ['tasks'],

    // v1 kept its conversation as a task too, which v2's conversation needs nothing of.
    held: {
      tasks: "task_id <> 'conversation'",
      task_runs: "task_id <> 'conversation'",
      task_waits: "task_id <> 'conversation'",
      timers: "task_id <> 'conversation'",
    },
    build: (context) =>
      v1Tasks({
        taskTools: context.taskTools,
        ownerZone: context.settings.ownerZone,
        toolRenames: collectToolRenames(
          { ...V1_TOOL_NAMES, ...V1_GOOGLE_TOOL_NAMES },
          context.taskTools,
        ),
        carryTask: context.carryTask,
        readAccountIDs: context.readAccountIDs,
        readNowMs: context.clock.now,
        v1ConfigFile: context.settings.v1ConfigFile,
      }),
  },
  { features: ['coding'], build: () => v1Coding() },
  { features: [], build: () => v1Rules() },
  {
    features: ['mcp'],
    build: (context) =>
      v1MCP({
        v1ConfigFile: context.settings.v1ConfigFile,
        isUsedName: context.isUsedName,
      }),
  },
  { features: ['code'], build: () => v1Code() },

  // after the code runs, whose files some images came from
  { features: ['images'], build: () => v1Images() },
  {
    features: ['screens'],
    build: (context) => v1Screens({ sourceDir: context.settings.sourceDir }),
  },
];
