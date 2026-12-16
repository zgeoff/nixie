#!/usr/bin/env bun
import { existsSync } from 'node:fs';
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
import type { RuleCandidate } from '@heynixie/v1-tasks';
import { buildRuleCandidateOptions } from './build-rule-candidate-options.ts';
import { parseCLIArgs, usage } from './parse-cli-args.ts';
import { pickTaskToolRenames } from './pick-task-tool-renames.ts';
import { writeRuleCandidate } from './write-rule-candidate.ts';

const REFUSED_NO_CANDIDATE = 'the import was refused, so it wrote no candidate rules file';
const NO_RULES_IN_FORCE = 'v1 holds no rule in force, so the import wrote no candidate rules file';

// Exit 0: imported. Exit 2: refused, every reason on stdout as JSON, nothing written. Exit 64: bad
// arguments. Exit 1: an unexpected failure, or an active import whose candidate rules could not be
// written, their text then on stdout. The code is set, never forced, so a pipe gets all of stdout.
const parsed = parseCLIArgs(process.argv.slice(2), process.env);

if (parsed.kind === 'invalid') {
  process.stderr.write(`${parsed.issue}\n${usage}\n`);

  process.exitCode = 64;
} else if (parsed.rulesOut !== null && existsSync(parsed.rulesOut)) {
  process.stderr.write(
    `${parsed.rulesOut} already exists; name a folder for --rules-out that doesn't exist yet, never the folder NIXIE_RULES_DIR names\n`,
  );

  process.exitCode = 64;
} else {
  // Memory's quotes copy imported conversation messages, so both import in the same run. The loop
  // reads the imported messages, so it runs after the conversation. A task schedule in the owner's
  // zone needs NIXIE_OWNER_ZONE, so it never moves to another zone.
  const keywordIndex = openKeywordIndex();
  const rulesOut = parsed.rulesOut;
  const kept: { candidate: RuleCandidate | null } = { candidate: null };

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
      rules:
        rulesOut === null
          ? null
          : buildRuleCandidateOptions((candidate) => {
              kept.candidate = candidate;
            }),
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

  const candidate = outcome.kind === 'imported' ? kept.candidate : null;
  const rules = rulesOut === null ? null : writeRules(rulesOut, candidate);
  const exitCode = outcome.kind === 'imported' ? (rules?.exitCode ?? 0) : 2;
  const report = rules === null ? outcome : { ...outcome, rules: rules.report };

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);

  process.exitCode = exitCode;
}

// The import is active by now, so a failed write keeps the candidate's text in the report.
function writeRules(folder: string, candidate: RuleCandidate | null) {
  if (candidate === null) {
    return { exitCode: 2, report: { file: null, reason: REFUSED_NO_CANDIDATE } };
  }

  const listed = { carried: candidate.carried, leftOut: candidate.leftOut };

  if (candidate.text === null) {
    process.stderr.write(`${NO_RULES_IN_FORCE}; ${folder} was not created\n`);

    return { exitCode: 0, report: { file: null, reason: NO_RULES_IN_FORCE, ...listed } };
  }

  try {
    return { exitCode: 0, report: { file: writeRuleCandidate(folder, candidate.text), ...listed } };
  } catch (error) {
    process.stderr.write(
      `the import is active, and its candidate rules could not be written to ${folder}: ${error instanceof Error ? error.message : String(error)}. The candidate's text is in rules.text on stdout; save it to a new file and review it.\n`,
    );

    return { exitCode: 1, report: { file: null, text: candidate.text, ...listed } };
  }
}
