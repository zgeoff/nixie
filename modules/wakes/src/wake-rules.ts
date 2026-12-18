import { meaning, useKey } from '@heynixie/kernel';
import { z } from 'zod';
import { attachKey } from './attach-key.ts';
import type { Attachable, WakesPorts } from './attach-key.ts';
import { WAKES_SERVICE } from './constants.ts';
import type { WakeRules } from './types.ts';

const RULE_ID = meaning.id('wakes.rule');

interface WakeRulesOptions<Match> {
  readonly match: z.ZodType<Match>;
}

interface Installed {
  readonly feature: string;
}

interface WakeRulesUse extends Attachable {
  readonly service: typeof WAKES_SERVICE;
  readonly [useKey]: { readonly bind: (binding: Installed) => () => void };
}

// A source's rules for when its news wakes a thread. List the result in the feature's uses.
export function wakeRules<Match>(
  options: WakeRulesOptions<Match>,
): WakeRules<Match> & WakeRulesUse {
  const installed: { source: string | null; ports: WakesPorts | null } = {
    source: null,
    ports: null,
  };

  const read = () => {
    if (installed.source === null || installed.ports === null) {
      throw new Error(
        "these wake rules are not installed: list them in the feature's uses, and turn on wakes() in the plan",
      );
    }

    return { source: installed.source, ports: installed.ports };
  };

  return {
    service: WAKES_SERVICE,
    set: (wired, rule) => {
      const use = read();
      const match = z.json().parse(options.match.parse(rule.match));

      return use.ports.set(wired, use.source, { ...rule, match });
    },
    cancel: (wired, ruleID) => {
      const use = read();

      return use.ports.cancel(wired, use.source, ruleID);
    },
    readRules: async (wired) => {
      const use = read();

      const rules = await use.ports.readRules(wired, use.source);

      return rules.map((rule) => ({
        ruleID: rule.ruleID,
        match: options.match.parse(rule.match),
        threadID: rule.threadID,
        sinceMs: rule.sinceMs,
        untilMs: rule.untilMs,
        windowMs: rule.windowMs,
      }));
    },
    resolveWakes: async (wired, news) => {
      const use = read();

      const wakes = await use.ports.resolveWakes(wired, use.source, {
        atMs: news.atMs,
        fits: (match) => news.fits(options.match.parse(match)),
      });

      return wakes.map((wake) => ({
        threadID: wake.threadID,
        wake: wake.wake,
        ruleIDs: wake.ruleIDs.map((ruleID) => RULE_ID.parse(ruleID)),
      }));
    },
    [useKey]: {
      bind: (binding) => {
        installed.source = binding.feature;

        return () => {
          installed.source = null;
        };
      },
    },
    [attachKey]: (ports) => {
      installed.ports = ports;

      return () => {
        installed.ports = null;
      };
    },
  };
}
