import type { Harness, ResolvedProfile } from '@heynixie/models';
import { bindHarness, buildTaskRunLimits } from '@heynixie/models';
import type { GuestCommand } from '@heynixie/sandbox';
import type { CallTaskOptions } from '@heynixie/tasks/runner';
import { callRunnerKey, readCallTask } from '@heynixie/tasks/runner';
import type {
  DefinitionRunContext,
  DefinitionVersion,
  StartedTaskSetup,
  TaskRunOptions,
} from '@heynixie/tasks/task';
import {
  jobSkillToolNames,
  readDefinitionRunContext,
  readTaskSetup,
  selfNoteToolNames,
  startedTaskDefaultTools,
} from '@heynixie/tasks/task';
import type { ToolRun, ToolRunModel } from '@heynixie/tools/definition';
import { findHeldToolName } from '@heynixie/tools/names';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { buildGuestCommand } from './build-guest-command';
import type { SystemTaskSession } from './make-system-task-runner';
import { pickCallTools } from './pick-call-tools';
import type { SandboxRunnerOptions } from './sandbox-runner-options';

export interface RunReader {
  readonly options: SandboxRunnerOptions;
  readonly session: SystemTaskSession;
  readonly profiles: Readonly<Record<string, ResolvedProfile>>;
}

export interface StartedRun {
  readonly startedBy: string;

  // the version hash a definition's task runs, which its endpoint's tool list comes from
  readonly definitionHash: string | null;

  // set for a definition's task whose version holds the self-note grant, and for no other run: a
  // started task's options never grant it
  readonly hasSelfNoteGrant: boolean;

  // the self-note tools that the grant adds because the version's list leaves them out: they write
  // self-notes and nothing else
  readonly selfNoteOnlyTools: readonly string[];

  // the skills the version lists, or that a started task's start named, which the run's skill tools
  // and catalog follow; none for a call's task
  readonly skills: readonly string[];

  // the pins of the version the task run pinned, as the tool run takes them: no key for a started
  // task or a version that pins nothing
  readonly pinned: Pick<ToolRun, 'connectionPins'>;

  // set for a definition's task under a fresh context: the session reads the log after it
  readonly sinceSequence: number | null;
  readonly options: TaskRunOptions;
  readonly profile: ResolvedProfile;
  readonly harness: Harness;
  readonly command: GuestCommand;
  readonly model: ToolRunModel;

  // the call that the task holds, or null for a task that is no call's
  readonly call: CallTaskOptions | null;
}

export async function readStartedRun(runner: RunReader, taskID: string): Promise<StartedRun> {
  const setup = await readTaskSetup(runner.options.context, taskID);

  if (setup?.kind === 'definition') {
    return readDefinitionRun(runner, taskID);
  }

  invariant(setup?.kind === 'started', `the sandbox runner runs started tasks only, not ${taskID}`);

  if (setup.runner === callRunnerKey) {
    return readCallRun(runner, taskID, setup);
  }

  return buildStartedRun(runner, setup);
}

async function readDefinitionRun(runner: RunReader, taskID: string): Promise<StartedRun> {
  const context = runner.options.context;

  const found = await readDefinitionRunContext(context, taskID);

  invariant(found !== null, `the definition's task ${taskID} holds no version`);

  const version = await context.readDefinitionVersion(context.log.writer.db, found.definitionHash);

  invariant(version !== null, `the version ${found.definitionHash} of ${taskID} is not stored`);

  const choice =
    version.model === null
      ? undefined
      : runner.options.models.selectable.find((entry) => entry.name === version.model);

  invariant(
    version.model === null || choice !== undefined,
    `the model ${version.model ?? ''} is not defined`,
  );

  return buildRunParts(runner, {
    startedBy: found.report.target ?? taskID,
    options: {
      model: version.model,
      profile: choice?.profile ?? null,
      persona: version.persona,
      memory: version.memory,
      log: version.log,
      tools: pickRunTools(version, runner.options),
      report: found.report.mode,
      limits: buildTaskRunLimits(runner.options.models.limits.taskRun.default),
    },
    definitionHash: found.definitionHash,
    hasSelfNoteGrant: version.memory === 'self_notes',
    selfNoteOnlyTools: pickSelfNoteOnlyTools(version),
    skills: version.skills,
    pinned: pickPinned(version.connections),
    sinceSequence: pickSinceSequence(version.context, found),
  });
}

type RunParts = Pick<
  StartedRun,
  | 'startedBy'
  | 'options'
  | 'definitionHash'
  | 'hasSelfNoteGrant'
  | 'selfNoteOnlyTools'
  | 'skills'
  | 'pinned'
  | 'sinceSequence'
> &
  Partial<Pick<StartedRun, 'call'>>;

function buildRunParts(runner: RunReader, parts: RunParts): StartedRun {
  const profile =
    parts.options.profile === null
      ? runner.session.profile
      : runner.profiles[parts.options.profile];

  invariant(profile, `the task's profile ${parts.options.profile ?? ''} is not defined`);

  const harness = bindHarness(profile.profile);

  return {
    ...parts,
    profile,
    harness,
    command: buildGuestCommand(runner.options.sandboxes, harness.guest),
    model: { model: profile.profile.model, profile: profile.profile.id },
    call: parts.call ?? null,
  };
}

type SkillToolOptions = Pick<SandboxRunnerOptions, 'skillMountTools' | 'skillMountToolsOff'>;

// A version with memory read or the self-note grant gets the memory read tools, and the grant adds
// the 4 self-note write tools. Each tool its list names stays, as it does at memory read.
function pickRunTools(
  version: Pick<DefinitionVersion, 'memory' | 'tools' | 'skills'>,
  options: SkillToolOptions & Pick<SandboxRunnerOptions, 'memoryReadTools'>,
): readonly string[] {
  const picked = pickSkillTools(version, options);
  const listed = picked.listed;
  const skillTools = picked.skillTools;

  return match(version.memory)
    .with('none', () => [...new Set([...listed, ...skillTools])])
    .with('read', () => [...new Set([...listed, ...options.memoryReadTools, ...skillTools])])
    .with('self_notes', () => [
      ...new Set([...listed, ...options.memoryReadTools, ...selfNoteToolNames, ...skillTools]),
    ])
    .exhaustive();
}

interface SkillListRun {
  readonly tools: readonly string[];
  readonly skills: readonly string[];
}

interface SkillRunTools {
  readonly listed: readonly string[];
  readonly skillTools: readonly string[];
}

// A run that lists skills gets the skill tools and each mount tool that is on, and loses a mount
// tool that is off, which its list may hold from a start that had it on.
function pickSkillTools(run: SkillListRun, options: SkillToolOptions): SkillRunTools {
  if (run.skills.length === 0) {
    return { listed: run.tools, skillTools: [] };
  }

  return {
    listed: run.tools.filter((tool) => findHeldToolName(tool, options.skillMountToolsOff) === null),
    skillTools: [...jobSkillToolNames, ...options.skillMountTools],
  };
}

// A tool the version's list names writes as it does at memory read, so only the tools the grant
// adds are held to self-notes.
function pickSelfNoteOnlyTools(version: Pick<DefinitionVersion, 'memory' | 'tools'>): string[] {
  return version.memory === 'self_notes'
    ? selfNoteToolNames.filter((name) => !version.tools.includes(name))
    : [];
}

function pickPinned(
  connections: Readonly<Record<string, readonly string[]>>,
): StartedRun['pinned'] {
  return Object.keys(connections).length === 0 ? {} : { connectionPins: connections };
}

// A fresh context opens a session at each piece of work, and a continuing one keeps the last.
function pickSinceSequence(
  context: 'fresh' | 'continuing',
  found: DefinitionRunContext,
): number | null {
  return context === 'fresh' && found.pieceStart !== null ? found.pieceStart - 1 : null;
}

// A call's turns use the call role, or the conversation's profile when the role is unset. The call
// takes the conversation's persona, memory read and tool list, less the tools that start work or
// end a task run and those the calls feature leaves out.
async function readCallRun(
  runner: RunReader,
  taskID: string,
  setup: StartedTaskSetup,
): Promise<StartedRun> {
  const call = await readCallTask(runner.options.context, taskID);

  invariant(call !== null, `the call's task ${taskID} holds no call`);

  const roles = runner.options.models.roles;
  const calls = runner.options.calls;

  invariant(calls !== undefined, `the call's task ${taskID} runs where calls are off`);

  return buildRunParts(runner, {
    startedBy: setup.startedBy,
    options: {
      model: null,
      profile: roles.call ?? roles.conversation,
      persona: 'default',
      memory: 'read',
      log: 'own',
      tools: pickCallTools(
        calls.conversationToolNames,
        calls.addedToolNames,
        calls.excludedToolNames,
      ),
      report: 'none',
      limits: buildTaskRunLimits(runner.options.models.limits.taskRun.default),
    },
    definitionHash: null,
    hasSelfNoteGrant: false,
    selfNoteOnlyTools: [],
    skills: [],
    pinned: {},
    sinceSequence: null,
    call,
  });
}

function buildStartedRun(runner: RunReader, setup: StartedTaskSetup): StartedRun {
  // A task started by moving a message to it holds no options: no persona, no memory, default tools.
  const stored: TaskRunOptions = setup.options ?? {
    model: null,
    profile: null,
    persona: 'none',
    memory: 'none',
    log: 'own',
    tools: startedTaskDefaultTools,
    report: 'wake',
    limits: buildTaskRunLimits(runner.options.models.limits.taskRun.default),
  };

  const skills = stored.skills ?? [];
  const picked = pickSkillTools({ tools: stored.tools, skills }, runner.options);
  const options = { ...stored, tools: [...new Set([...picked.listed, ...picked.skillTools])] };

  return buildRunParts(runner, {
    startedBy: setup.startedBy,
    options,
    definitionHash: null,
    hasSelfNoteGrant: false,
    selfNoteOnlyTools: [],
    skills,
    pinned: pickPinned(options.connectionPins ?? {}),
    sinceSequence: null,
  });
}
