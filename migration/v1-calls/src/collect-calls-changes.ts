import type { ConversionItem } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import { z } from 'zod';
import type { CallsChange, CallsPlan, V1CallsSource } from './types.ts';

type Fields = Readonly<Record<string, string>>;

const RING_FIELDS: Fields = {
  ring_seconds: 'ringSeconds',
  ring_in_quiet_hours: 'ringsInQuietHours',
  rings_per_hour: 'ringsPerHour',
};

const LINE_FIELDS: Fields = { reconnect: 'reconnectLine', budget: 'allowanceLine' };

// The change that each v1 setting becomes. Each is a change of its own, so one that v2 refuses keeps
// no other out.
export function collectCallsChanges(source: V1CallsSource): CallsPlan {
  const switched =
    source.isDoNotDisturbOn === null
      ? []
      : [{ what: 'do not disturb', input: { doNotDisturb: source.isDoNotDisturbOn } }];

  // v1 read the voice files only with calls on.
  if (source.voice === null) {
    return { changes: switched, unrepresentable: [] };
  }

  const parts = [
    collectFields(source.voice, 'voice', RING_FIELDS),
    collectVoiceFile(source.voiceFile),
    collectFileFields(source.linesFile, 'voice/lines.yaml', LINE_FIELDS),
  ];

  return {
    changes: [...switched, ...parts.flatMap((part) => part.changes)],
    unrepresentable: parts.flatMap((part) => part.unrepresentable),
  };
}

// Lists each v1 field that is set, named by where v1 kept it.
function collectFields(section: unknown, place: string, fields: Fields): CallsPlan {
  const changes: CallsChange[] = [];

  if (isRecord(section)) {
    for (const [name, field] of Object.entries(fields)) {
      if (section[name] !== undefined) {
        changes.push({ what: `${place}.${name}`, input: { [field]: section[name] } });
      }
    }
  }

  return { changes, unrepresentable: [] };
}

const VOICE_PATH = 'voice/voice.yaml';

const voiceFile = z.object({
  provider: z.literal('grok-voice').optional(),
  model: z.string().min(1).optional(),
  voice: z.string().min(1).optional(),
  price_per_minute: z.number().positive().optional(),
});

// v1 charged the price only when the provider, the model and the voice stood beside it.
function collectVoiceFile(text: string | null): CallsPlan {
  const read = parseYAML(text, VOICE_PATH);

  if (read.kind === 'unreadable') {
    return { changes: [], unrepresentable: [read.item] };
  }

  const parsed = voiceFile.safeParse(read.value ?? {});

  if (!parsed.success) {
    return { changes: [], unrepresentable: [buildUnreadableItem(VOICE_PATH)] };
  }

  const model = parsed.data.model;
  const voice = parsed.data.voice;
  const price = parsed.data.price_per_minute;
  const hasPrice = parsed.data.provider !== undefined && voice !== undefined && price !== undefined;

  return {
    changes: [
      ...(voice === undefined ? [] : [{ what: `${VOICE_PATH}.voice`, input: { voice } }]),
      ...(model === undefined
        ? []
        : [
            {
              what: `${VOICE_PATH}.model`,
              input: { model, ...(hasPrice ? { dollarsPerMinute: price } : {}) },
            },
          ]),
    ],
    unrepresentable: [],
  };
}

type ParsedYAML =
  | { readonly kind: 'read'; readonly value: unknown }
  | { readonly kind: 'unreadable'; readonly item: ConversionItem };

function parseYAML(text: string | null, path: string): ParsedYAML {
  try {
    return { kind: 'read', value: text === null ? null : Bun.YAML.parse(text) };
  } catch {
    return { kind: 'unreadable', item: buildUnreadableItem(path) };
  }
}

function buildUnreadableItem(what: string): ConversionItem {
  return { what, detail: "the import can't read it: set the voice and its lines in the app" };
}

function collectFileFields(text: string | null, path: string, fields: Fields): CallsPlan {
  const read = parseYAML(text, path);

  return read.kind === 'unreadable'
    ? { changes: [], unrepresentable: [read.item] }
    : collectFields(read.value, path, fields);
}
