import { field, useKey } from '@heynixie/kernel';
import { z } from 'zod';
import { attachKey } from './attach-key.ts';
import type { Attachable } from './attach-key.ts';
import { THREADS_SERVICE } from './constants.ts';
import { createAttachment } from './create-attachment.ts';
import type { WakeRules } from './types.ts';

const RULE_ID = field.id('threads.rule');

interface WakeRulesOptions<Match> {
  readonly match: z.ZodType<Match>;
}

interface Installed {
  readonly feature: string;
}

interface WakeRulesUse extends Attachable {
  readonly service: typeof THREADS_SERVICE;
  readonly [useKey]: { readonly bind: (binding: Installed) => () => void };
}

// A source's rules for when its news wakes a thread. List the result in the feature's uses.
export function wakeRules<Match>(
  options: WakeRulesOptions<Match>,
): WakeRules<Match> & WakeRulesUse {
  const attachment = createAttachment<Installed>();

  const read = () => ({
    source: attachment.readBinding().feature,
    ports: attachment.readPorts().wakeRules,
  });

  return {
    service: THREADS_SERVICE,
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

      const live = await use.ports.readRules(wired, use.source);

      return live.map((rule) => ({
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
    [useKey]: { bind: attachment.bind },
    [attachKey]: { attach: attachment.attach, types: {} },
  };
}
