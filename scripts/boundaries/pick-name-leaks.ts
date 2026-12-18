import type { NameLeaksConfig } from '@zgeoff/chex/config';
import type { WorkspacePackage } from './types.ts';

// The core packages use some feature names as plain words: a refusal's code, a projection the event
// log feeds in memory, a field that holds a time. A feature's name in any other identifier is still a
// leak.
const plainWords = ['code', 'memory', 'time'];

const ignoredIdentifiers = [
  'codePointAt',
  'MemoryFeed',
  'MemoryProjection',
  'MemoryReplay',
  'timeMs',
];

const exceptions = [
  {
    where: 'modules/kernel/src/authoring/field.ts',
    names: ['time'],
    reason: 'a time is one meaning an operation input can declare',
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
    where: 'modules/kernel/src/types.ts',
    names: ['time'],
    reason: 'a time is one kind of answer a question can ask for',
  },
  {
    where: 'modules/agent/src/loop/time/split-date-parts.ts',
    names: ['time'],
    reason: 'Intl names its option timeZone',
  },
  {
    where: 'modules/scheduling/src/zone/build-zone-parts.ts',
    names: ['time'],
    reason: 'Intl names its option timeZone',
  },
  {
    where: 'modules/scheduling/src/zone/is-time-zone.ts',
    names: ['time'],
    reason: 'Intl names its option timeZone',
  },
];

// A core package serves every feature, so its code holds no feature's name: the folders are the
// src folders of the core packages, and the names are the folder names of the feature packages.
// chex refuses an exception that matches nothing, so only the exceptions in a checked folder go in.
export function pickNameLeaks(packages: readonly WorkspacePackage[]): NameLeaksConfig {
  const folders = packages
    .filter((workspacePackage) => workspacePackage.tags?.includes('core') === true)
    .map((workspacePackage) => `${workspacePackage.folder}/src`);

  return {
    folders,
    names: packages
      .filter((workspacePackage) => workspacePackage.tags?.includes('feature') === true)
      .map((workspacePackage) => workspacePackage.folder.split('/').at(-1) ?? ''),
    plainWords,
    ignoredIdentifiers,
    exceptions: exceptions.filter((exception) =>
      folders.some((folder) => exception.where.startsWith(`${folder}/`)),
    ),
  };
}
