import { parseJSONOrNull } from '../utils/parse-json-or-null';
import type { ComputerHopFrame } from './computer-hop-frame';
import type { ComputerReply } from './computer-reply';
import { computerReplySchema } from './computer-reply';

const decoder = new TextDecoder();

export type ComputerGuestFrame = ComputerHopFrame | ComputerReply;

// A frame from a computer guest: a hop to scan, or the reply that ends a request.
export function decodeComputerGuestFrame(bytes: Uint8Array): ComputerGuestFrame {
  const value = parseJSONOrNull(decoder.decode(bytes));

  if (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    (value.kind === 'hop' || value.kind === 'hop-browser-url') &&
    'url' in value &&
    typeof value.url === 'string'
  ) {
    return { kind: value.kind, url: value.url };
  }

  if (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    (value.kind === 'hop-content' || value.kind === 'hop-browser-content') &&
    'text' in value &&
    typeof value.text === 'string'
  ) {
    return { kind: value.kind, text: value.text };
  }

  if (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    value.kind === 'hop-cookies' &&
    'text' in value &&
    typeof value.text === 'string'
  ) {
    return { kind: 'hop-cookies', text: value.text };
  }

  if (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    value.kind === 'card_frames_picked' &&
    'fill' in value &&
    typeof value.fill === 'string' &&
    'origins' in value &&
    Array.isArray(value.origins) &&
    value.origins.every((origin): origin is string => typeof origin === 'string')
  ) {
    return { kind: 'card_frames_picked', fill: value.fill, origins: value.origins };
  }

  return computerReplySchema.parse(value);
}
