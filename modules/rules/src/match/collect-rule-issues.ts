import { parseContact } from '@heynixie/kernel';
import { checkCondition } from '../condition/check-condition.ts';
import { PLACE_LIST_NAME } from '../constants.ts';
import type { InstalledNames, MatchFields, RuleBody } from '../types.ts';
import { isPatternMatch } from './is-pattern-match.ts';

// What the client shows about a rule: each effect name no installed feature has, which matches no
// action until one is installed, each cause type that nothing installed has, each list of places
// that nothing keeps, and a condition that fails its check.
export function collectRuleIssues(body: RuleBody, installed: InstalledNames): readonly string[] {
  const known = installed.effects;
  const blocks = [body, ...(body.except ?? [])];
  const patterns = blocks.flatMap((fields) => fields.effects ?? []);

  const unknownEffects = [...new Set(patterns)].filter(
    (pattern) => ![...known].some((effect) => isPatternMatch(pattern, effect)),
  );

  const issues = unknownEffects.map(
    (pattern) =>
      `it names ${pattern}, which no installed feature has, so that name matches no action until a feature that has it is installed`,
  );

  issues.push(
    ...collectUnknownCauses(blocks, installed.causeTypes).map(
      (type) =>
        `it names the cause ${type}, which nothing installed has, so that name matches no action until something that has it is installed`,
    ),
  );

  const places = blocks.flatMap((fields) => {
    const destinations = fields.impact?.destinations;

    return destinations === undefined || destinations === 'none'
      ? []
      : destinations.flatMap((entry) => entry.in ?? []);
  });

  const unkept = [...new Set(places)].filter(
    (place) => PLACE_LIST_NAME.test(place) && !installed.placeLists.has(place),
  );

  issues.push(
    ...unkept.map(
      (name) =>
        `nothing keeps the list ${name}, so that name matches no place until something does`,
    ),
  );

  const hosts = blocks.flatMap((fields) => {
    const destinations = fields.impact?.destinations;

    return destinations === undefined || destinations === 'none'
      ? []
      : destinations.filter((entry) => entry.kind === 'host').flatMap((entry) => entry.in ?? []);
  });

  // An IPv6 host is in brackets, which hold its colons.
  issues.push(
    ...[...new Set(hosts)]
      .filter((host) => /[:/]/u.test(host.replace(/^\[.*\]$/u, '')))
      .map(
        (host) =>
          `it names the host ${host}, and a host has no scheme, port or path, so that name matches no place`,
      ),
  );

  const origins = blocks.flatMap((fields) => {
    const destinations = fields.impact?.destinations;

    return destinations === undefined || destinations === 'none'
      ? []
      : destinations.filter((entry) => entry.kind === 'origin').flatMap((entry) => entry.in ?? []);
  });

  issues.push(
    ...[...new Set(origins)]
      .filter((origin) => !isOriginName(origin))
      .map(
        (origin) =>
          `it names the origin ${origin}, and an origin is a scheme, a host and a port, such as http://192.168.1.20:11434, so that name matches no site that nixie can contact`,
      ),
  );

  if (body.condition !== undefined) {
    const checked = checkCondition({ cel: body.condition, note: body.note });

    if (!checked.ok) {
      issues.push(`its condition fails the check (${checked.fault}: ${checked.detail})`);
    }
  }

  return issues;
}

// A rule names a cause by its type alone or as one exact subject.
function collectUnknownCauses(
  blocks: readonly MatchFields[],
  causeTypes: ReadonlySet<string>,
): readonly string[] {
  const named = blocks.flatMap((fields) => [
    ...(fields.cause ?? []),
    ...(fields.subjects ?? []).map((subject) => subject.type),
  ]);

  return [...new Set(named)].filter((type) => !causeTypes.has(type));
}

function isOriginName(name: string): boolean {
  return (
    PLACE_LIST_NAME.test(name) ||
    (name.includes('*') ? /^https?:\/\/[^/\s]+$/u.test(name) : parseContact(name).kind === 'parsed')
  );
}
