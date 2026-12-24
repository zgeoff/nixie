import { isRecord } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { V1PlaceRecord, V1PlaceRow } from '../types.ts';
import { parseV1Pattern } from './parse-v1-pattern.ts';
import type { ReadablePlace } from './parse-v1-pattern.ts';

export interface V1Entry {
  // the place as v1 writes it in a rule, or null when v1 no longer holds it
  readonly pattern: string | null;
  readonly place: ReadablePlace | null;
  readonly name: string | null;
}

// What v1 shows for a row of its directory. The words of an address, a number, a handle and a contact
// are only in the sealed part of its records.
export function resolveV1Entry(
  row: V1PlaceRow,
  records: ReadonlyMap<number, V1PlaceRecord>,
): V1Entry {
  if (row.kind === 'site' || row.kind === 'mail_domain') {
    const domain = row.domain === null || !row.hasSubdomains ? row.domain : `*.${row.domain}`;
    const pattern = domain === null || row.kind === 'site' ? domain : `*@${domain}`;

    return { pattern, place: parseOptionalPattern(pattern), name: toOneLine(row.name) };
  }

  const added = records.get(row.addedSequence)?.fields ?? null;
  const changed = row.nameSequence === null ? null : records.get(row.nameSequence)?.fields;

  // v1 falls back to the first name when the record that changed it is gone.
  const named = isRecord(changed) && 'name' in changed ? changed : added;
  const name = toOneLine(toText(named?.['name']));

  if (row.origin === 'contact') {
    const pattern = toText(added?.['destination']);
    const place = parseOptionalPattern(pattern);

    // v1 never read a contact as a site.
    return { pattern, place: place?.kind === 'site' ? null : place, name };
  }

  const pattern = pickKeyPattern(added?.['key']);

  return { pattern, place: parseOptionalPattern(pattern), name };
}

function parseOptionalPattern(pattern: string | null): ReadablePlace | null {
  return pattern === null ? null : parseV1Pattern(pattern);
}

// nixie puts a name on cards, so it keeps none that could pass for a line of its own.
function toOneLine(name: string | null): string | null {
  const line = (name ?? '')
    .replaceAll(/\p{Bidi_Control}/gu, '')
    .replaceAll(/[\s\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .trim();

  return line === '' ? null : line;
}

function toText(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function pickKeyPattern(key: unknown): string | null {
  if (!isRecord(key)) {
    return null;
  }

  return match(key['kind'])
    .with('address', () => toText(key['address']))
    .with('phone', () => toText(key['e164']))
    .with('handle', () => {
      const channel = toText(key['channel']);
      const id = toText(key['id']);

      return channel === null || id === null ? null : `${channel}:${id}`;
    })
    .otherwise(() => null);
}
