import { listOperations } from '@heynixie/kernel';
import type { Feature, Service } from '@heynixie/kernel';
import type { ConsentOptions } from './types.ts';

// The features and services that an app installs.
export interface InstalledParts {
  readonly features: readonly Feature[];
  readonly services: readonly Service[];
}

type NamingOptions = Pick<
  ConsentOptions,
  | 'alwaysAsk'
  | 'neverAsk'
  | 'leftOutOfOfferedRules'
  | 'neverStanding'
  | 'questionLimitByOperationMs'
  | 'tapLevels'
  | 'widenByRule'
>;

interface NameList {
  readonly list: keyof NamingOptions;
  readonly names: readonly string[];
  readonly known: ReadonlySet<string>;
}

// Each wrong name in the consent options and its list, or null. A name that nothing has would never
// apply, so an action that should always ask would run. A name whose feature is left out is no issue.
export function findNameIssue(consent: NamingOptions, installed: InstalledParts): string | null {
  const owners = [
    ...installed.services.flatMap((service) => service.owner ?? []),
    ...installed.features,
    ...installed.features.flatMap((feature) => feature.features?.() ?? []),
  ];

  const listed = listOperations(installed.features, installed.services);

  const operations = new Set<string>(listed.map((operation) => operation.operation));
  const effects = new Set<string>(listed.flatMap((operation) => operation.effects));

  const types = new Set(
    owners.flatMap((owner) => Object.keys(owner.subjects).map((type) => `${owner.name}.${type}`)),
  );

  const owned = [...owners.map((owner) => `${owner.name}.`), ...operations, ...types];

  const names = new Set(owned.map((name) => pickOwner(name)));

  const lists: readonly NameList[] = [
    { list: 'alwaysAsk', names: consent.alwaysAsk, known: effects },
    { list: 'neverStanding', names: consent.neverStanding, known: effects },
    {
      list: 'tapLevels',
      names: consent.tapLevels === 'none' ? [] : Object.keys(consent.tapLevels),
      known: new Set([...effects, ...operations]),
    },
    { list: 'neverAsk', names: consent.neverAsk, known: operations },
    {
      list: 'questionLimitByOperationMs',
      names: Object.keys(consent.questionLimitByOperationMs ?? {}),
      known: operations,
    },
    {
      list: 'widenByRule',
      names: consent.widenByRule.flatMap((entry) => entry.operations),
      known: operations,
    },
    { list: 'leftOutOfOfferedRules', names: consent.leftOutOfOfferedRules, known: types },
  ];

  const issues = lists.flatMap((list) => collectIssues(list, names));

  return issues.length === 0 ? null : issues.join('; ');
}

// The feature that a name starts with.
function pickOwner(name: string): string {
  return name.slice(0, name.indexOf('.'));
}

const NAME_PATTERN = /^[a-z][a-z\d]*\.\S+$/u;

function collectIssues(list: NameList, owners: ReadonlySet<string>): readonly string[] {
  return list.names.flatMap((name) => {
    // No feature has such a name, so nothing left out can explain it.
    if (!NAME_PATTERN.test(name)) {
      return [`${list.list} names ${name}, which isn't a feature, a dot and a name`];
    }

    const owner = pickOwner(name);

    return owners.has(owner) && !list.known.has(name)
      ? [`${list.list} names ${name}, which ${owner} doesn't have`]
      : [];
  });
}
