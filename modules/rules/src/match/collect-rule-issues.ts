import { parseContact } from '@heynixie/kernel';
import { checkCondition } from '../condition/check-condition.ts';
import { PLACE_LIST_NAME } from '../constants.ts';
import type { InstalledNames, MatchFields, RuleBody } from '../types.ts';
import { isPatternMatch } from './is-pattern-match.ts';
import { normalizeHost } from './normalize-host.ts';
import { normalizeOrigin } from './normalize-origin.ts';

// What the client shows about a rule: each name that nothing installed has or keeps, each place that no
// site can match, and a condition that fails its check or compares an address with a capital.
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

  if (body.needsReview === true) {
    issues.push(
      'Review this rule. Some actions changed during the upgrade, so nixie restricted what it can do.',
    );
  }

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
    ...collectPlaceNames(blocks, 'host')
      .filter((host) => !isHostName(host))
      .map(
        (host) =>
          `it names the host ${host}, and ${pickNameFault(host, 'a host has no scheme, port or path')}, so that name matches no place`,
      ),
    ...collectPlaceNames(blocks, 'origin')
      .filter((origin) => !isOriginName(origin))
      .map(
        (origin) =>
          `it names the origin ${origin}, and ${pickNameFault(origin, 'an origin is a scheme, a host and a port, such as http://192.168.1.20:11434')}, so that name matches no site that nixie can contact`,
      ),
    ...collectPlaceNames(blocks, 'payment-frame')
      .filter((frame) => !isOriginName(frame))
      .map(
        (frame) =>
          `it names the payment frame ${frame}, and ${pickNameFault(frame, 'a payment frame is https and a host, such as https://pay.example')}, so that name matches no frame`,
      ),
    ...[...new Set(blocks.flatMap((fields) => fields.actors ?? []))]
      .filter((actorID) => !installed.actorIDs.has(actorID))
      .map(
        (actorID) =>
          `it names the unknown ID ${actorID}, which no agent or other caller has, so it matches no action`,
      ),
  );

  if (body.condition !== undefined) {
    const checked = checkCondition({ cel: body.condition, note: body.note });

    const faults = checked.ok
      ? checked.capitals.map(
          (text) =>
            `its condition compares a place with ${JSON.stringify(text)}, and nixie holds each address in lower case, so that text matches no address. Write ${JSON.stringify(text.toLowerCase())} instead`,
        )
      : [`its condition fails the check (${checked.fault}: ${checked.detail})`];

    issues.push(...faults);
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

// Each name once that the rule lists for places of the kind.
function collectPlaceNames(blocks: readonly MatchFields[], kind: string): readonly string[] {
  const names = blocks.flatMap((fields) => {
    const destinations = fields.impact?.destinations;

    return destinations === undefined || destinations === 'none'
      ? []
      : destinations.filter((entry) => entry.kind === kind).flatMap((entry) => entry.in ?? []);
  });

  return [...new Set(names)];
}

// What a * may stand for in a host: a letter, or some parts of an IP address.
const HOST_TEXTS = ['x', '1', '1.1', '1.1.1', ':1', '::1'];

function isHostName(name: string): boolean {
  return (
    PLACE_LIST_NAME.test(name) ||
    (!isOtherNotation(name) &&
      HOST_TEXTS.some((text) => {
        const host = normalizeHost(name).replaceAll('*', text);

        return URL.parse(`https://${host}`)?.hostname === host;
      }))
  );
}

// Whether an IP address with a * writes a part in octal or hex. A request carries plain numbers, so it
// meets none, and with a letter for the * it would pass as the name of a site.
function isOtherNotation(host: string): boolean {
  const parts = normalizeHost(host).split('.');

  return (
    host.includes('*') &&
    parts.every((part) => /^(?:[\d*]+|0x[\da-f*]*)$/u.test(part)) &&
    parts.some((part) => /^0[\dx]/u.test(part))
  );
}

function pickNameFault(name: string, usual: string): string {
  if (isOtherNotation(name.replace(/^\w+:\/\//u, '').replace(/:[\d*]+$/u, ''))) {
    return 'an IP address with a * takes each part as a plain number, such as 192.168.1.*';
  }

  const isMixed = name.split('.').some((label) => label.includes('*') && /[^ -~]/u.test(label));

  return isMixed ? 'a * can’t share a part of a name with a letter outside ASCII' : usual;
}

const ORIGIN_PATTERN = /^https?:\/\/(?<host>\[[^\]/\s]+\]|[^/\s:]+)(?::(?<port>[\d*]+))?$/u;

function isOriginName(name: string): boolean {
  if (PLACE_LIST_NAME.test(name)) {
    return true;
  }

  if (!name.includes('*')) {
    return parseContact(name).kind === 'parsed';
  }

  const parts = ORIGIN_PATTERN.exec(normalizeOrigin({ name, within: undefined }).origin)?.groups;
  const port = parts?.['port'];

  return (
    parts !== undefined &&
    isHostName(parts['host'] ?? '') &&
    (port === undefined || isPortName(port))
  );
}

const MAX_PORT = 65_535;

function isPortName(port: string): boolean {
  return Array.from({ length: MAX_PORT }, (_, index) => String(index + 1)).some((text) =>
    isPatternMatch(port, text),
  );
}
