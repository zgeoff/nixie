import { isRecord } from '@zgeoff/std';
import { z } from 'zod';
import type { CallsChange, CallsPlan, V1CallsSource } from './types.ts';

type Fields = Readonly<Record<string, string>>;

const RING_FIELDS: Fields = {
  ring_seconds: 'ringSeconds',
  ring_in_quiet_hours: 'ringsInQuietHours',
  rings_per_hour: 'ringsPerHour',
};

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
    collectLinesFile(source.linesFile),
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

// v1 left out a whole voice file that broke one of its rules, and used its own settings instead.
const voiceFile = z.strictObject({
  provider: z.literal('grok-voice').exactOptional(),
  model: z.string().min(1).exactOptional(),
  voice: z.string().min(1).exactOptional(),
  price_per_minute: z.number().positive().max(1000).exactOptional(),
});

// v1 charged the price only when the provider, the model and the voice stood beside it.
function collectVoiceFile(text: string | null): CallsPlan {
  const file = parseFile(text, voiceFile);

  if (file === null) {
    return buildUnreadablePlan(VOICE_PATH);
  }

  const model = file.model;
  const voice = file.voice;
  const price = file.price_per_minute;
  const hasPrice = file.provider !== undefined && voice !== undefined && price !== undefined;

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

// An empty file sets nothing, as no file does. null means that v1 would not have used the file.
function parseFile<Schema extends z.ZodType>(
  text: string | null,
  schema: Schema,
): z.output<Schema> | null {
  try {
    const value: unknown = text === null ? null : Bun.YAML.parse(text);
    const parsed = schema.safeParse(value ?? {});

    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function buildUnreadablePlan(what: string): CallsPlan {
  return {
    changes: [],
    unrepresentable: [
      { what, detail: "the import can't read it: set the voice and its lines in the app" },
    ],
  };
}

const LINES_PATH = 'voice/lines.yaml';

const linesFile = z.strictObject({
  reconnect: z.string().min(1).exactOptional(),
  budget: z.string().min(1).exactOptional(),
});

const LINE_FIELDS: Fields = { reconnect: 'reconnectLine' };

function collectLinesFile(text: string | null): CallsPlan {
  const file = parseFile(text, linesFile);

  if (file === null) {
    return buildUnreadablePlan(LINES_PATH);
  }

  const kept = collectFields(file, LINES_PATH, LINE_FIELDS);

  const dropped =
    file.budget === undefined
      ? []
      : [{ what: `${LINES_PATH}.budget`, detail: 'left out, because no cost ends a call in v2' }];

  return { changes: kept.changes, unrepresentable: dropped };
}
