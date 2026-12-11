import { writeFoldOrder } from '../fold/write-fold-order';
import { readItemLabels } from '../label/read-item-labels';
import { readRetopicPlan } from '../retopic/read-retopic-plan';
import { readRetopicShown } from '../retopic/read-retopic-shown';
import { removeRetopicCardOfForgotten } from '../retopic/remove-retopic-card-of-forgotten';
import { writeRetopic } from '../retopic/write-retopic';
import { readCitedRuleSources } from '../source/read-cited-rule-sources';
import { readItemSources } from '../source/read-item-sources';
import type { StoreParts } from '../types';
import { readItemSubject } from '../write/read-item-subject';
import type { MemoryWrites } from '../write/types';
import { writeEditLabels } from '../write/write-edit-labels';
import { writePinItem } from '../write/write-pin-item';
import { writeRemember } from '../write/write-remember';
import { writeRetire } from '../write/write-retire';
import { writeUnpin } from './write-unpin';

export function buildMemoryWrites(parts: StoreParts): MemoryWrites {
  return {
    remember: (request) => writeRemember(parts, request),
    editLabels: (request) => writeEditLabels(parts, request),
    retire: (request) => writeRetire(parts, request),
    pin: (request) => writePinItem(parts, request),
    unpin: (request) => writeUnpin(parts, request),
    readItemSubject: (itemID) => readItemSubject(parts, itemID),
    readCitedRuleSources: (eventIDs) => readCitedRuleSources(parts.context.log, eventIDs),
    readItemSources: (itemIDs) => readItemSources(parts, itemIDs),
    readItemLabels: (itemID) => readItemLabels(parts, itemID),
    readTopics: (excludedItemID) => Promise.resolve(parts.labels.collectTopics(excludedItemID)),
    retopic: (request) => writeRetopic(parts, request),
    readRetopicPlan: (source, target) => readRetopicPlan(parts, source, target),
    readRetopicShown: (callSequence) => readRetopicShown(parts, callSequence),
    removeRetopicCardOfForgotten: (callSequence, itemIDs) =>
      removeRetopicCardOfForgotten(parts, callSequence, itemIDs),
    writeFoldOrder: (request) => writeFoldOrder(parts, request),
  };
}
