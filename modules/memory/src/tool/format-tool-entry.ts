import type { LogRecord } from '@heynixie/log/records';
import { toolResultCodec } from '@heynixie/tools/records';
import { mintBlockID, renderFenced } from '@heynixie/wire/text';
import type { ShortIDLookup } from '../utils/key/swapped-keys';
import { swapToolResultUUIDs } from './swap-tool-result-uuids';

// The text of a tool result as the model reads it: the message, or the result, alone. A result of
// an earlier release can hold a search's costUSD, which the model never read, so the top-level
// costUSD is dropped unless the tool's sources name it.
export function formatToolEntry(
  record: LogRecord,
  fields: Readonly<Record<string, unknown>>,
  lookup: ShortIDLookup,
): string {
  const text = formatEntryJSON(record, fields, lookup);

  return isOutsideResult(record) && typeof fields['message'] !== 'string'
    ? renderFenced({
        tag: 'tool-result',
        attributes: { source: 'untrusted' },
        text,
        fence: mintBlockID(),
      })
    : text;
}

function formatEntryJSON(
  record: LogRecord,
  fields: Readonly<Record<string, unknown>>,
  lookup: ShortIDLookup,
): string {
  const message = fields['message'];

  if (typeof message === 'string') {
    return JSON.stringify({ message });
  }

  if ('result' in fields) {
    return JSON.stringify({
      result: swapToolResultUUIDs(dropUnnamedCost(fields['result'], record), lookup),
    });
  }

  return JSON.stringify(fields);
}

function dropUnnamedCost(result: unknown, record: LogRecord): unknown {
  if (!isPlainObject(result) || !Object.hasOwn(result, 'costUSD')) {
    return result;
  }

  const sources = toolResultCodec.tryDecodePartial(record.payload)?.sources ?? {};

  if (Object.hasOwn(sources, 'costUSD')) {
    return result;
  }

  const { costUSD: _cost, ...rest } = result;

  return rest;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// A result whose every field came from outside nixie, which the model first read inside a fence.
function isOutsideResult(record: LogRecord): boolean {
  if (record.kind !== 'tool_result') {
    return false;
  }

  const sources = Object.values(toolResultCodec.tryDecodePartial(record.payload)?.sources ?? {});

  return sources.length > 0 && sources.every((source) => source === 'untrusted');
}
