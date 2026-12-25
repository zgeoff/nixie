import type { CallsRead } from '../types.ts';

export interface MockCallsReadOptions extends Partial<Omit<CallsRead, 'settings'>> {
  readonly settings?: Partial<CallsRead['settings']>;
}

// What calls.read answers a browser with a key and no call.
export function buildMockCallsRead(options: MockCallsReadOptions = {}): CallsRead {
  return {
    isConnected: true,
    service: 'Lark Voice',
    origin: 'https://speech.example',
    voices: ['wren', 'finch'],
    defaultModel: 'speaker-1',
    call: null,
    ...options,
    settings: {
      model: 'speaker-1',
      voice: 'wren',
      dollarsPerMinute: 0.25,
      doNotDisturb: false,
      ringsInQuietHours: false,
      ringSeconds: 45,
      ringsPerHour: 3,
      reconnectLine: 'I lost you there.',
      allowanceLine: 'Time is up for today.',
      ...options.settings,
    },
  };
}
