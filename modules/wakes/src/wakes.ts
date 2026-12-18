import { defineFeature } from '@heynixie/kernel';
import type { Service } from '@heynixie/kernel';
import { messages } from '@heynixie/threads';
import { attachKey, readAttachable } from './attach-key.ts';
import type { WakesPorts } from './attach-key.ts';
import { WAKES_SERVICE } from './constants.ts';
import { readLiveRules } from './rules/read-live-rules.ts';
import { WAKES_MIGRATIONS } from './rules/wakes-migrations.ts';
import { WAKES_PROJECTION } from './rules/wakes-projection.ts';
import { writeRuleEnded } from './rules/write-rule-ended.ts';
import { writeRuleSet } from './rules/write-rule-set.ts';
import type { ReadThread } from './rules/write-rule-set.ts';
import { writeWakes } from './rules/write-wakes.ts';
import type { WakesTables } from './types.ts';

// The user's wake rules, shared by every source of news. It keeps no news and does no work of its
// own: a source asks it, then delivers.
export function wakes(): Service<typeof WAKES_SERVICE> {
  const kit = defineFeature<WakesTables>()({
    name: WAKES_SERVICE,
    subjects: { rule: { shortIDPrefix: 'z' } },
    migrations: WAKES_MIGRATIONS,
  });

  const threads = messages({});
  const readThread: ReadThread = (tx, threadID) => threads.readThread(tx.wired, threadID);

  const ports: WakesPorts = {
    set: kit.port((tx, source, rule) => writeRuleSet(tx, readThread, source, rule)),
    cancel: kit.port(async (tx, source, ruleID) => {
      const live = await readLiveRules(tx, source);

      if (!live.some((rule) => rule.ruleID === ruleID)) {
        return false;
      }

      await writeRuleEnded(tx, ruleID, 'cancelled');

      return true;
    }),
    readRules: kit.readPort(readLiveRules),
    resolveWakes: kit.port((tx, source, news) => writeWakes(tx, readThread, source, news)),
  };

  return {
    key: WAKES_SERVICE,
    owner: kit.feature({
      operations: {},
      projections: [kit.projection(WAKES_PROJECTION)],
      uses: [threads],
    }),
    start: (uses) => {
      const releases = uses.map((installed) => readAttachable(installed)[attachKey](ports));

      return {
        stop: () => {
          for (const release of releases) {
            release();
          }

          return Promise.resolve([]);
        },
      };
    },
  };
}
