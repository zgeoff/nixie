import type { DefinitionsInForce, SkillRef } from '@heynixie/definitions';
import { loadSkillFrontmatters, loadSkillVersions } from '@heynixie/definitions';
import type { Log } from '@heynixie/log/records';
import type { Logger } from '@heynixie/logger';
import type { SkillShowing, ToolRegistry, ToolRun } from '@heynixie/tools/definition';
import { match } from 'ts-pattern';
import { loadSkillPin } from '../skill/load-skill-pin';
import { findShownContext } from './find-shown-context';
import { isSkillForTool } from './is-skill-for-tool';
import { readShownHashes } from './read-shown-hashes';
import { toSkillBody } from './to-skill-body';
import { writeShownMarks } from './write-shown-marks';

// What the registry knows of a tools entry. An unlisted name sits under a configured server that has
// not listed its tools yet, so its tools may still appear.
export type SkillToolStatus = 'known' | 'unknown' | 'unlisted';

export interface SkillShowingContext {
  readonly log: Log;
  readonly logger: Logger;
  readonly readInForce: () => DefinitionsInForce | null;
  readonly readSkillList: (run: ToolRun, inForce: DefinitionsInForce | null) => readonly string[];
  readonly registry: Pick<ToolRegistry, 'serverIDs'>;
  readonly pickToolStatus: (name: string) => SkillToolStatus;
}

// Reads the skills a call shows: the pinned skills the run may read, whose tools list names the
// call's tool, at a version the call's context has not been shown.
export function makeSkillShowingReader(
  context: SkillShowingContext,
): (tool: string, run: ToolRun) => Promise<SkillShowing | null> {
  // a stored version never changes, so its tools list holds for the life of the process
  const toolLists = new Map<string, readonly string[]>();
  const loggedNames = new Set<string>();

  return async (tool, run) => {
    const shownContext = findShownContext(run);

    if (shownContext === null) {
      return null;
    }

    const pin = await loadSkillPin(context.log, run.thread);

    if (pin === null) {
      return null;
    }

    const held = readRunSkills(pin, run, context);

    await readToolLists(context.log, toolLists, held);

    for (const skill of held) {
      writeUnknownNames(context, loggedNames, skill, toolLists.get(skill.skillHash) ?? []);
    }

    const listed = held.filter((skill) =>
      isSkillForTool(toolLists.get(skill.skillHash) ?? [], tool, context.registry.serverIDs),
    );

    if (listed.length === 0) {
      return null;
    }

    const shown = await readShownHashes(context.log.writer.db, shownContext);

    const unshown = listed.filter((skill) => !shown.has(skill.skillHash));

    if (unshown.length === 0) {
      return null;
    }

    const versions = await loadSkillVersions(
      context.log.writer.db,
      unshown.map((skill) => skill.skillHash),
    );

    const skills = unshown
      .toSorted((left, right) => left.name.localeCompare(right.name))
      .flatMap((skill) => {
        const version = versions.get(skill.skillHash);

        return version === undefined
          ? []
          : [{ name: skill.name, skillHash: skill.skillHash, body: toSkillBody(version.files) }];
      });

    return skills.length === 0
      ? null
      : { skills, writeShown: (tx, marks) => writeShownMarks(tx, shownContext, marks) };
  };
}

// A job run and a worker run hold only the pinned skills on their own list, as skill_read does.
function readRunSkills(
  pin: readonly SkillRef[],
  run: ToolRun,
  context: SkillShowingContext,
): readonly SkillRef[] {
  if (run.skills === undefined) {
    return pin;
  }

  const listed = new Set(context.readSkillList(run, context.readInForce()));

  return pin.filter((skill) => listed.has(skill.name));
}

async function readToolLists(
  log: Log,
  toolLists: Map<string, readonly string[]>,
  skills: readonly SkillRef[],
): Promise<void> {
  const missing = skills.map((skill) => skill.skillHash).filter((hash) => !toolLists.has(hash));

  if (missing.length === 0) {
    return;
  }

  const frontmatters = await loadSkillFrontmatters(log.writer.db, missing);

  for (const [skillHash, frontmatter] of frontmatters) {
    toolLists.set(skillHash, frontmatter.tools);
  }
}

// Only a logged name is remembered: a known name can lose its tool when a server relists, and an
// unlisted one can gain it, so each later call checks them again.
function writeUnknownNames(
  context: SkillShowingContext,
  loggedNames: Set<string>,
  skill: SkillRef,
  names: readonly string[],
): void {
  for (const name of names) {
    const key = `${skill.skillHash}\0${name}`;

    if (loggedNames.has(key)) {
      continue;
    }

    match(context.pickToolStatus(name))
      .with('known', 'unlisted', () => {})
      .with('unknown', () => {
        loggedNames.add(key);

        context.logger(
          'skills.tool_unknown',
          { skill: skill.name, skillHash: skill.skillHash, tool: name },
          'warn',
        );
      })
      .exhaustive();
  }
}
