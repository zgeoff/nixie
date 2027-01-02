import { isCheckMet, isPatternMatch } from '@heynixie/rules';
import type { MatchFields, RuleBody } from '@heynixie/rules';
import { FORMER_ACCOUNTS } from './former-accounts.ts';

interface Translation {
  readonly before: string;
  readonly provider: string | null;
  readonly scoped: readonly string[];
}

const moved: Translation[] = FORMER_ACCOUNTS.flatMap((account) => {
  const provider = account.provider;
  const uses = account.purposes.map((purpose) => `${purpose}.${provider}`);

  return [
    {
      before: `${account.feature}.connect`,
      provider: account.previous,
      scoped: [
        `models.connect.${provider}`,
        ...uses.flatMap((use) => [
          `models.replace.${use}`,
          account.feature === 'calls' ? 'calls.allow' : `models.allow.${use}`,
        ]),
      ],
    },
    {
      before: `${account.feature}.disconnect`,
      provider: account.previous,
      scoped: uses.flatMap((use) => [`models.revoke.${use}`, `models.disconnect.${use}`]),
    },
  ];
});

const targets = [
  'models.allow',
  'models.revoke',
  'models.replace',
  'models.disconnect',
  'models.connect',
  'calls.allow',
  'models.catalogues',
];

const before = [...new Set([...moved.map((entry) => entry.before), 'images.catalogues'])];

export function convertModelRule(rule: RuleBody, installed: readonly string[]) {
  const { name, ruling, except, condition, note, expiresAtMs, ...fields } = rule;
  const allow = ruling === 'allow';

  const prior = installed.filter(
    (effect) => !targets.some((target) => effect === target || effect.startsWith(`${target}.`)),
  );

  const affected = [
    ...before,
    ...installed.filter((effect) => !prior.includes(effect)),
    ...targets,
  ];

  const dependsOnInput =
    condition !== undefined && /\b(?:args|operation|effects)\b/u.test(condition);

  const main = convertFields(fields, { allow, prior, affected, dependsOnInput });

  const exceptions = (except ?? []).map((block) =>
    convertFields(block, { allow: !allow, prior, affected, dependsOnInput: false }),
  );

  if (main === null && exceptions.every((block) => block === null)) {
    return null;
  }

  const review = main?.review === true || exceptions.some((block) => block?.review === true);

  const blocks = (except ?? []).flatMap((block, index) => {
    const result = exceptions[index];

    if (result === null || result === undefined) {
      return [block];
    }

    if (result.disabled) {
      return allow ? [{ effects: targets }] : [];
    }

    return result.retained === undefined ? [result.fields] : [result.fields, result.retained];
  });

  if (main?.disabled === true) {
    blocks.push({ effects: ['*.*'] });
  }

  const explicit = new Set(rule.effects);

  for (const entry of moved) {
    if (rule.effects?.includes(entry.before) === true) {
      for (const effect of entry.scoped) {
        explicit.add(effect);
        explicit.add(effect.split('.').slice(0, 2).join('.'));
      }
    }
  }

  const implicitEffects = allow
    ? (main?.fields.effects ?? []).filter((effect) => !explicit.has(effect))
    : [];

  const body: RuleBody = {
    ...(implicitEffects.length === 0 ? {} : { implicitEffects }),
    name,
    ruling,
    ...(main?.fields ?? fields),
    ...(expiresAtMs === undefined ? {} : { expiresAtMs }),
    ...(condition === undefined || (!allow && dependsOnInput && main?.review === true)
      ? {}
      : { condition }),
    ...(note === undefined ? {} : { note }),
    ...(blocks.length === 0 ? {} : { except: blocks }),
  };

  const retained = main?.retained;

  const extra =
    retained === undefined
      ? null
      : { ...rule, ...retained, ...(blocks.length === 0 ? {} : { except: blocks }) };

  return { body, review, extra };
}

interface Conversion {
  readonly prior: readonly string[];
  readonly affected: readonly string[];
  readonly allow: boolean;
  readonly dependsOnInput: boolean;
}

interface Converted {
  readonly fields: MatchFields;
  readonly review: boolean;
  readonly disabled: boolean;
  readonly retained?: MatchFields;
}

function convertFields(fields: MatchFields, options: Conversion): Converted | null {
  const { effects, checks, actors, ...other } = fields;
  const allow = options.allow;
  const patterns = effects ?? ['*.*'];

  if (
    effects === undefined &&
    checks === undefined &&
    !options.dependsOnInput &&
    (!allow || fields.impact?.changesData === false || fields.impact?.undoable === true)
  ) {
    if (actors?.includes('system/images') !== true || actors.includes('system/models')) {
      return null;
    }

    // Only the catalogue moved. Keep the rule for all the original callers and
    // extend restrictions to that job alone, without giving another worker access.
    return allow
      ? { fields, review: true, disabled: false }
      : {
          fields: { ...fields, actors: ['system/models'], effects: ['models.catalogues'] },
          retained: fields,
          review: true,
          disabled: false,
        };
  }

  if (!patterns.some((pattern) => options.affected.some((name) => isPatternMatch(pattern, name)))) {
    return null;
  }

  // A restriction keeps matching later tools. An allow can only cover the uses the
  // owner had then, so list those by name and ask the owner to review what changed.
  let frozen = false;

  const unchanged = patterns.flatMap((pattern) => {
    if (!options.affected.some((name) => isPatternMatch(pattern, name))) {
      return [pattern];
    }

    if (!allow && (pattern.includes('*') || !before.includes(pattern))) {
      return [pattern];
    }

    frozen ||= pattern.includes('*');

    return options.prior.filter((effect) => isPatternMatch(pattern, effect));
  });

  const transformed: string[] = [];
  const applies = (name: string) => patterns.some((pattern) => isPatternMatch(pattern, name));
  const catalogue = applies('images.catalogues');
  const selected = moved.filter((entry) => applies(entry.before));

  const narrowed =
    checks?.every((check) => check.arg === 'provider') === true &&
    unchanged.length === 0 &&
    !catalogue;

  const changedActor = catalogue && actors?.includes('system/images') === true;

  const inexact =
    (checks !== undefined && !narrowed) ||
    options.dependsOnInput ||
    (changedActor && (unchanged.length > 0 || selected.length > 0));

  let withheld = false;

  if (!inexact || !allow) {
    if (catalogue) {
      transformed.push('models.catalogues');
    }

    for (const entry of selected) {
      const input = entry.provider === null ? {} : { provider: entry.provider };

      if (narrowed && !checks.every((check) => isCheckMet(check, input, allow))) {
        continue;
      }

      for (const effect of entry.scoped) {
        if (allow && effect.startsWith('models.disconnect.')) {
          continue;
        }

        // Supplying a new key never authorised reusing another account's key.
        if (allow && (effect.startsWith('models.allow.') || effect === 'calls.allow')) {
          withheld = true;
          continue;
        }

        if (allow) {
          transformed.push(effect.split('.').slice(0, 2).join('.'));
        }

        transformed.push(effect);
      }
    }
  }

  const retained =
    inexact && !allow && unchanged.length > 0
      ? { ...fields, effects: [...new Set(unchanged)] }
      : undefined;

  const next = [...new Set([...transformed, ...(retained === undefined ? unchanged : [])])];

  if (next.length === 0) {
    return {
      fields,
      review: true,
      disabled: true,
      ...(retained === undefined ? {} : { retained }),
    };
  }

  const callers =
    changedActor && (!allow || !inexact)
      ? [
          ...new Set(
            actors.flatMap((actor) => {
              if (actor !== 'system/images') {
                return [actor];
              }

              return selected.length === 0 ? ['system/models'] : [actor, 'system/models'];
            }),
          ),
        ]
      : actors;

  return {
    fields: {
      ...other,
      effects: next,
      ...(callers === undefined ? {} : { actors: callers }),
      ...(checks === undefined || narrowed || !allow ? {} : { checks }),
    },
    review: inexact || frozen || withheld,
    disabled: false,
    ...(retained === undefined ? {} : { retained }),
  };
}
