import type { InstalledUse } from '@heynixie/kernel';
import { z } from 'zod';
import { TEXT_TYPE } from '../constants.ts';
import { hasUnclearFileMark } from '../messages/has-unclear-file-mark.ts';
import { isRunnable, runnerKey } from '../runners/runner-key.ts';
import { collectTriggers } from '../triggers/collect-triggers.ts';
import { isOffering } from '../triggers/offer-key.ts';
import { isWaiting } from '../triggers/wait-key.ts';
import type { AnyMessageType } from '../types.ts';
import { attachKey, pickAttachable } from './attach-key.ts';

// Why the service refuses its uses, or null: a feature runs a kind of thread that the capabilities
// table lacks, lists two runners, declares one name for two message types, or marks a file that
// nothing can give or find, or its triggers or waits don't fit.
export function findUsesIssue(
  uses: readonly InstalledUse[],
  isKindNamed: (kind: string) => boolean,

  // The types that mark a file, or null when the distribution gives files.
  ungivenTypes: readonly string[] | null,
): string | null {
  const runners: string[] = [];

  const types = new Map<string, AnyMessageType>();

  for (const installed of uses) {
    for (const [name, type] of Object.entries(pickAttachable(installed)[attachKey].types)) {
      const stored = `${installed.feature}.${name}`;
      const known = types.get(stored);

      if (known !== undefined && known !== type) {
        return `${installed.feature} declares the message type ${name} twice; declare it once`;
      }

      types.set(stored, type);
    }

    const use: object = installed.use;

    if (!isRunnable(use)) {
      continue;
    }

    const kind = installed.feature;

    // A thread that follows its starter has the starter's column.
    if (use[runnerKey].options.followsStarter !== true && !isKindNamed(kind)) {
      return `${installed.feature} runs threads of the kind ${kind}, which no row of the capabilities table names`;
    }

    if (runners.includes(installed.feature)) {
      return `${installed.feature} lists two runners; list one`;
    }

    runners.push(installed.feature);
  }

  return (
    findUnclearIssue(types) ??
    (ungivenTypes === null ? null : findFilesIssue(ungivenTypes)) ??
    findTriggersIssue(uses, runners)
  );
}

// Refused at start, because a file that a value doesn't show would reach nobody, with no word to the
// sender.
function findUnclearIssue(types: ReadonlyMap<string, AnyMessageType>): string | null {
  const unclear = [...types].find(([, type]) =>
    hasUnclearFileMark(z.toJSONSchema(type.value, { unrepresentable: 'any' })),
  );

  return unclear === undefined
    ? null
    : `the message type ${unclear[0]} marks a file under a pattern of keys, or in a field that takes text too; give the file a field of its own`;
}

// Any feature may deliver a text, so a text that names a file is refused as it is sent.
function findFilesIssue(ungivenTypes: readonly string[]): string | null {
  const marking = ungivenTypes.find((name) => name !== TEXT_TYPE);

  return marking === undefined
    ? null
    : `the message type ${marking} marks a file, and the distribution passes no giveFiles; pass giveFiles to threads.create()`;
}

// A feature lists two offers or two waits, a trigger's message type is one its feature declares
// nowhere, or a feature waits with no runner, whose kind of thread the wait hears by.
function findTriggersIssue(
  uses: readonly InstalledUse[],
  runners: readonly string[],
): string | null {
  const offering = uses.filter((installed) => isOffering(installed.use));
  const waiting = uses.filter((installed) => isWaiting(installed.use));

  for (const list of [offering, waiting]) {
    const names = list.map((installed) => installed.feature);
    const repeated = names.find((name, index) => names.indexOf(name) !== index);

    if (repeated !== undefined) {
      return `${repeated} lists two ${list === offering ? 'offers of triggers' : 'uses of waits'}; list one`;
    }
  }

  for (const offer of collectTriggers(uses).offers.values()) {
    if (offer.type === null) {
      return `${offer.feature} offers ${offer.on}, whose message type no threads.messages.use() of ${offer.feature} declares`;
    }
  }

  const runnerless = waiting.find((installed) => !runners.includes(installed.feature));

  return runnerless === undefined
    ? null
    : `${runnerless.feature} waits for triggers and runs no threads; list a threads.runners.use() beside its waits, since a wait hears by its runner's kind of thread`;
}
