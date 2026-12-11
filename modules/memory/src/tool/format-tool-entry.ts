import type { ContentSource, LogRecord } from '@heynixie/log/records';
import {
  isOutsideSources,
  renderOutsideResult,
  renderOutsideText,
  toolResultCodec,
} from '@heynixie/tools/records';
import { mintBlockID } from '@heynixie/wire/text';
import type { ShortIDLookup } from '../utils/key/swapped-keys';
import { swapToolResultUUIDs } from './swap-tool-result-uuids';

// The text of a tool result as the model first read it, outside fence included. A result of an
// earlier release can hold a search's costUSD, which the model never read, so the top-level costUSD
// is dropped unless the tool's sources name it.
export function formatToolEntry(
  record: LogRecord,
  fields: Readonly<Record<string, unknown>>,
  lookup: ShortIDLookup,
): string {
  const sources = pickResultSources(record);
  const isOutside = sources !== null && isOutsideSources(sources);
  const message = fields['message'];

  if (typeof message === 'string') {
    return isOutside ? renderOutsideText(message, mintBlockID) : JSON.stringify({ message });
  }

  if (!('result' in fields)) {
    return JSON.stringify(fields);
  }

  const result = swapToolResultUUIDs(dropUnnamedCost(fields['result'], sources), lookup);

  return isOutside && isPlainObject(result)
    ? renderOutsideResult(result, mintBlockID)
    : JSON.stringify({ result });
}

type ResultSources = Readonly<Record<string, ContentSource>>;

// The sources of a tool result record, or null for any other record. A result with no sources, such
// as one from before sources were saved, has no known provenance, so it reads as outside content.
function pickResultSources(record: LogRecord): ResultSources | null {
  if (record.kind !== 'tool_result') {
    return null;
  }

  return toolResultCodec.tryDecodePartial(record.payload)?.sources ?? {};
}

function dropUnnamedCost(result: unknown, sources: ResultSources | null): unknown {
  if (!isPlainObject(result) || !Object.hasOwn(result, 'costUSD')) {
    return result;
  }

  if (sources !== null && Object.hasOwn(sources, 'costUSD')) {
    return result;
  }

  const { costUSD: _cost, ...rest } = result;

  return rest;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
