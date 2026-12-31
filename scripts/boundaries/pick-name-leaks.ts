import type { NameLeaksConfig } from '@zgeoff/chex/config';
import type { WorkspacePackage } from './types.ts';

// The core packages use some feature names as plain words: a refusal's code, a projection in memory, a
// field that holds a time, the type of a health check, the calls that a model makes, the places an
// action reaches, the texts that a search reads. A feature's name in any other identifier is still a leak.
const plainWords = ['calls', 'code', 'health', 'memory', 'places', 'texts', 'time'];

const ignoredIdentifiers = [
  'codePointAt',
  'HealthCheck',
  'healthCheck',
  'HealthPort',
  'MemoryFeed',
  'MemoryProjection',
  'MemoryReplay',
  'memoryMiB',
  'placesBefore',
  'searchParams',
  'timeLimitMs',
  'timeMs',
  'timeZone',
];

// The kernel knows a service only by the key a use names, so a core package holds no service's
// name beyond its own. `secret` and `file` stay plain words, so only the keys are banned.
const serviceNames = [
  'devices',
  'timers',
  'search',
  'files',
  'secrets',
  'threads',
  'agent',
  'sandboxes',
];

// The core package that each service lives in, whose code holds its own name.
const owned = {
  agent: ['modules/agent/src'],
  devices: ['modules/devices/src'],
  files: ['modules/files/src'],
  sandboxes: ['modules/sandboxes/src'],
  search: ['modules/search/src'],
  secrets: ['modules/secrets/src'],
  threads: ['modules/threads/src'],
  timers: ['modules/timers/src'],
};

const exceptions = [
  {
    where: 'modules/versions/src',
    names: ['agent', 'agents'],
    reason:
      'an item belongs to the agent that made it unless it is marked system, and the features share that one rule here, knowing an agent only by the ID that the distribution gives',
  },
  {
    where: 'modules/threads/src/triggers',
    names: ['agent'],
    reason:
      'a trigger wakes every agent of its thread or the one it names, knowing an agent only by the ID that the distribution gives',
  },
  {
    where: 'modules/threads/src/schema/types.ts',
    names: ['agent'],
    reason: 'a trigger keeps the ID of the one agent it wakes, as the distribution gives it',
  },
  {
    where: 'testing/distribution/src',
    names: serviceNames,
    reason: 'it starts every core service that a feature can use, as a distribution does',
  },
  {
    where: 'modules/kernel/src/authoring/collect-marked-values.ts',
    names: ['time'],
    reason: 'a time is one field mark an operation input can declare',
  },
  {
    where: 'modules/kernel/src/authoring/field.ts',
    names: ['time'],
    reason: 'a time is one field mark an operation input can declare',
  },
  {
    where: 'modules/kernel/src/kernel-ops/kernel-op-schemas.ts',
    names: ['time'],
    reason: 'a time is one kind of edit an answer can make to a held input',
  },
  {
    where: 'modules/kernel/src/questions/question-schemas.ts',
    names: ['time'],
    reason: 'a time is one kind of answer a question can ask for',
  },
  {
    where: 'modules/kernel/src/authoring/types.ts',
    names: ['time'],
    reason: 'a time is one kind of edit a line of a description can take',
  },
  {
    where: 'modules/http-surface/src',
    names: ['files'],
    reason:
      'the web server takes uploads and serves bytes at /rpc/files/, round the two operations that decide on them',
  },
  {
    where: 'modules/http-surface/src',
    names: ['images'],
    reason: "a page's policy lists the sites that its pictures load from",
  },
  {
    where: 'modules/sandboxes/src',
    names: ['images'],
    reason: 'a sandbox starts from a container image',
  },
  {
    where: 'modules/devices/src',
    names: ['code'],
    reason: 'a code is what you type to sign a device in',
  },
  {
    where: 'modules/http-surface/src/sessions/pick-enrolment.ts',
    names: ['code'],
    reason: 'a code is what you type to sign a device in',
  },
  {
    where: 'modules/http-surface/src/returns',
    names: ['code'],
    reason:
      'a code is what an outside service sends your browser back with, to be traded for a token',
  },
  {
    where: 'modules/secrets/src/sign-in',
    names: ['code'],
    reason:
      'a code is what an outside service sends your browser back with, to be traded for a token',
  },
  {
    where: 'modules/agent/src',
    names: ['threads'],
    reason: "the agent runs threads, as the design's table allows",
  },
  {
    where: 'modules/agent/src',
    names: ['files'],
    reason: 'a message and a result carry files, which the agent words for a model',
  },
  {
    where: 'modules/agent/src/words',
    names: ['time'],
    reason: 'a time is one field mark, which the agent words in a zone for a model',
  },
  {
    where: 'modules/tool-surface/src',
    names: ['agent'],
    reason: 'the tool surface is one way for a model of the agent to use operations',
  },
  {
    where: 'modules/agent/src/surfaces/render',
    names: ['time'],
    reason: 'a time is one field mark, which the form of a tool words for a model',
  },
  {
    where: 'modules/threads/src/record',
    names: ['search'],
    reason:
      "threads.read finds a thread's words through threads' own search use, declared in its uses as memory's is: one service using another, which the user agreed in https://github.com/zgeoff/nixie/pull/2263",
  },
  {
    where: 'modules/threads/src/service/create-threads-service.ts',
    names: ['search'],
    reason:
      'threads declares its search use in its uses, as memory does, only when the distribution makes the record searchable: one service using another, which the user agreed in https://github.com/zgeoff/nixie/pull/2263',
  },
];

// A core package and a package for tests serve every feature, so their code names no feature, and no
// service that they don't own. chex refuses an exception or an owned path that matches nothing, so
// only those in a checked folder go in.
export function pickNameLeaks(packages: readonly WorkspacePackage[]): NameLeaksConfig {
  const folders = packages
    .filter((workspacePackage) => ['core', 'testing'].includes(workspacePackage.kind))
    .map((workspacePackage) => `${workspacePackage.folder}/src`);

  return {
    folders,
    names: [
      ...packages
        .filter((workspacePackage) => workspacePackage.kind === 'feature')
        .map((workspacePackage) => workspacePackage.folder.split('/').at(-1) ?? ''),
      ...serviceNames,
    ],
    plainWords,
    ignoredIdentifiers,
    exceptions: exceptions.filter((exception) => isChecked(exception.where, folders)),
    owned: Object.fromEntries(
      Object.entries(owned).map(([name, paths]) => [
        name,
        paths.filter((path) => isChecked(path, folders)),
      ]),
    ),
  };
}

function isChecked(path: string, folders: readonly string[]): boolean {
  return folders.some((folder) => path === folder || path.startsWith(`${folder}/`));
}
