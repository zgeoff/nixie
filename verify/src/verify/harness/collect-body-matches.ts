import type { ScriptedModelRequest } from '@heynixie/testing';
import type { z } from 'zod';

type ScriptedBody = NonNullable<ScriptedModelRequest['body']>;

// Every value in the request's messages that the schema accepts, in the order the messages hold
// them. A tool result reaches the model as JSON text inside a message or a tool result block, so
// each string is parsed as JSON where it can be.
export function collectBodyMatches<Schema extends z.ZodType>(
  body: ScriptedBody,
  schema: Schema,
): z.output<Schema>[] {
  return collectMatches(body.messages ?? [], schema);
}

function collectMatches<Schema extends z.ZodType>(
  value: unknown,
  schema: Schema,
): z.output<Schema>[] {
  if (typeof value === 'string') {
    const parsed = parseJSONText(value);

    return parsed === undefined ? [] : collectMatches(parsed, schema);
  }

  if (Array.isArray(value)) {
    return value.flatMap((item) => collectMatches(item, schema));
  }

  if (typeof value !== 'object' || value === null) {
    return [];
  }

  const matched = schema.safeParse(value);

  return matched.success
    ? [matched.data]
    : Object.values(value).flatMap((item) => collectMatches(item, schema));
}

function parseJSONText(text: string): unknown {
  const fenced =
    /^<tool-result source="untrusted" fence="(?<fence>[0-9a-f]+)">\n(?<body>[\s\S]*)\n<\/tool-result fence="\k<fence>">$/u.exec(
      text,
    );

  const trimmed = (fenced?.groups?.['body'] ?? text).trim();

  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    return undefined;
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);

    return parsed;
  } catch {
    return undefined;
  }
}
