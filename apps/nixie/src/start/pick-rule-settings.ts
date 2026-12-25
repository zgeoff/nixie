import type { NixieEnvSettings } from '../types.ts';
import { RULE_SETTINGS } from './constants.ts';
import type { RuleSettings } from './types.ts';

// The settings of the rules and the approvals, each at its default when the deployment leaves it out.
export function pickRuleSettings(settings: NixieEnvSettings): RuleSettings {
  const defaults = RULE_SETTINGS;

  return {
    suggest: {
      approvals: settings.NIXIE_PROPOSED_RULES_APPROVALS ?? defaults.suggest.approvals,
      windowDays: settings.NIXIE_PROPOSED_RULES_WINDOW_DAYS ?? defaults.suggest.windowDays,
      quietDays: settings.NIXIE_PROPOSED_RULES_QUIET_DAYS ?? defaults.suggest.quietDays,
    },
    maxMandateHours: settings.NIXIE_MANDATES_MAX_HOURS ?? defaults.maxMandateHours,
    laterTimes: {
      afterMinutes:
        settings.NIXIE_APPROVALS_DEFER_DEFAULT_MINUTES ?? defaults.laterTimes.afterMinutes,
      eveningAt: settings.NIXIE_APPROVALS_DEFER_EVENING_AT ?? defaults.laterTimes.eveningAt,
      morningAt: settings.NIXIE_APPROVALS_DEFER_MORNING_AT ?? defaults.laterTimes.morningAt,
    },
    lapseDays: {
      action: settings.NIXIE_APPROVALS_LAPSE_DAYS_ACTION ?? defaults.lapseDays.action,
      skill: settings.NIXIE_APPROVALS_LAPSE_DAYS_SKILL ?? defaults.lapseDays.skill,
      ruleChange: settings.NIXIE_APPROVALS_LAPSE_DAYS_RULE_CHANGE ?? defaults.lapseDays.ruleChange,
      prompt: settings.NIXIE_APPROVALS_LAPSE_DAYS_PROMPT ?? defaults.lapseDays.prompt,
    },
  };
}
