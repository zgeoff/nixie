#!/usr/bin/env bun
import {
  NIXIE_TASK_TOOL_NAMES,
  V1_TOOL_NAMES,
  buildNixieFeatures,
  openNixieKeyRing,
} from '@heynixie/nixie';
import { openKeywordIndex } from '@heynixie/store-sqlite';
import { v1Conversation } from '@heynixie/v1-conversation';
import { v1Definitions } from '@heynixie/v1-definitions';
import { runImport } from '@heynixie/v1-import';
import { v1Loop } from '@heynixie/v1-loop';
import { v1Memory } from '@heynixie/v1-memory';
import { v1Notebook } from '@heynixie/v1-notebook';
import { v1Reminders } from '@heynixie/v1-reminders';
import { v1Tasks } from '@heynixie/v1-tasks';
import { parseCLIArgs, usage } from './parse-cli-args.ts';
import { pickTaskToolRenames } from './pick-task-tool-renames.ts';

// Exit 0: imported and activated. Exit 2: refused, with every reason on stdout as JSON and nothing
// at the target. Exit 64: bad arguments. Exit 1: an unexpected failure, on stderr. The exit code is
// set, never forced, so a pipe receives all of stdout.
const parsed = parseCLIArgs(process.argv.slice(2), process.env);

if (parsed.kind === 'invalid') {
  process.stderr.write(`${parsed.issue}\n${usage}\n`);

  process.exitCode = 64;
} else {
  // Memory's quotes copy imported conversation messages, so both import in the same run. The loop
  // reads the imported messages, so it runs after the conversation. A task schedule in the owner's
  // zone needs NIXIE_OWNER_ZONE, so it never moves to another zone.
  const keywordIndex = openKeywordIndex();

  // The definitions folder nixie start reads, which the import checks against the one v1 ran.
  const definitionsDir = process.env['NIXIE_DEFINITIONS_DIR'];

  const importers = [
    v1Definitions({
      definitionsDir: definitionsDir === undefined || definitionsDir === '' ? null : definitionsDir,
    }),
    v1Reminders(),
    v1Notebook(),
    v1Conversation(),
    v1Loop(),
    v1Memory(),
    v1Tasks({
      taskTools: NIXIE_TASK_TOOL_NAMES,
      ownerZone: parsed.ownerZone,
      toolRenames: pickTaskToolRenames(V1_TOOL_NAMES),
    }),
  ];

  const outcome = await runImport(parsed.options, importers, {
    features: buildNixieFeatures({
      keywordIndex,
      ...(parsed.ownerZone === null ? {} : { ownerZone: parsed.ownerZone }),
    }),
    openKeyRing: openNixieKeyRing,
  }).finally(() => {
    keywordIndex.close();
  });

  const exitCode = outcome.kind === 'imported' ? 0 : 2;

  process.stdout.write(`${JSON.stringify(outcome, null, 2)}\n`);

  process.exitCode = exitCode;
}
