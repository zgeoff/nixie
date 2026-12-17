import type { JsonObject, Parsed } from '@heynixie/core';
import { match } from 'ts-pattern';
import type { MemoryEvent } from '../types.ts';
import { parseItemContent } from './parse-item-content.ts';

// Checks one event's kind and payload against the public event shapes. The projection applies only
// what passes, and an importer checks what it builds before appending it.
export function parseMemoryEvent(kind: string, payload: JsonObject): Parsed<MemoryEvent> {
  return match(kind)
    .returnType<Parsed<MemoryEvent>>()
    .with('memory.remembered', (named) => {
      const itemID = payload['itemID'];
      const isPinned = payload['isPinned'];
      const content = parseItemContent(kind, payload);

      if (typeof itemID !== 'string' || itemID === '') {
        return invalid(kind, 'itemID');
      }

      if (typeof isPinned !== 'boolean') {
        return invalid(kind, 'isPinned');
      }

      const version = payload['version'];

      if (version !== undefined && !isLaterVersion(version)) {
        return invalid(kind, 'version');
      }

      return content.kind === 'invalid'
        ? content
        : {
            kind: 'valid',
            input: {
              kind: named,
              payload: {
                itemID,
                isPinned,
                ...content.input,
                ...(version === undefined ? {} : { version }),
              },
            },
          };
    })
    .with('memory.edited', (named) => {
      const version = payload['version'];
      const content = parseItemContent(kind, payload);

      if (!isLaterVersion(version)) {
        return invalid(kind, 'version');
      }

      return content.kind === 'invalid'
        ? content
        : { kind: 'valid', input: { kind: named, payload: { version, ...content.input } } };
    })
    .with('memory.retired', (named) => {
      const isLapse = payload['isLapse'];

      return typeof isLapse === 'boolean'
        ? { kind: 'valid', input: { kind: named, payload: { isLapse } } }
        : invalid(kind, 'isLapse');
    })
    .with('memory.restored', (named) => ({ kind: 'valid', input: { kind: named, payload: {} } }))
    .with('memory.pinned', (named) => {
      const isPinned = payload['isPinned'];

      return typeof isPinned === 'boolean'
        ? { kind: 'valid', input: { kind: named, payload: { isPinned } } }
        : invalid(kind, 'isPinned');
    })
    .with('memory.quoted', (named) => {
      const quote = payload['quote'];

      return typeof quote === 'string'
        ? { kind: 'valid', input: { kind: named, payload: { quote } } }
        : invalid(kind, 'quote');
    })
    .otherwise(() => ({ kind: 'invalid', issue: `${kind} is not a memory event kind` }));
}

function invalid(kind: string, field: string): { kind: 'invalid'; issue: string } {
  return { kind: 'invalid', issue: `${kind} needs a valid ${field}` };
}

function isLaterVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 2;
}
