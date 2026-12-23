import type { ScriptedReply } from '@heynixie/agent/test-utils';
import type { JsonObject, JsonValue } from '@heynixie/kernel';
import { STORY_MARK } from './constants.ts';
import type { StoryNixie } from './types.ts';

// The same nixie, with the story's own word at both ends of each text that the user or the model
// writes, so even a text cut short is found in a line of the log. A text that holds the word already
// stays as it is, for a file whose start or end must hold something else.
export function markTexts(nixie: StoryNixie): StoryNixie {
  return {
    ...nixie,
    act: (operation, input) => nixie.act(operation, markValue(input)),
    queueAnswers: (...answers) => {
      nixie.queueAnswers(...answers.map((answer) => markAnswer(answer)));
    },
  };
}

// An ID, a zone or a time holds no space, and stays whole.
function markValue(value: JsonValue): JsonValue {
  if (typeof value === 'string') {
    return /\s/u.test(value) ? markText(value) : value;
  }

  if (value === null || typeof value !== 'object') {
    return value;
  }

  return isList(value) ? value.map((item) => markValue(item)) : markObject(value);
}

function markText(text: string): string {
  return text.includes(STORY_MARK) ? text : `${STORY_MARK} ${text} ${STORY_MARK}`;
}

function isList(value: JsonValue): value is readonly JsonValue[] {
  return Array.isArray(value);
}

function markObject(value: JsonObject): JsonObject {
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, markValue(item)]));
}

function markAnswer(answer: ScriptedReply): ScriptedReply {
  return {
    ...answer,
    ...(answer.text === undefined ? {} : { text: markText(answer.text) }),
    ...(answer.reasoning === undefined
      ? {}
      : {
          reasoning: answer.reasoning.map((part) =>
            part.text === '' ? part : { ...part, text: markText(part.text) },
          ),
        }),
    ...(answer.fail === undefined
      ? {}
      : { fail: { ...answer.fail, detail: markText(answer.fail.detail) } }),
    ...(answer.toolUses === undefined
      ? {}
      : {
          toolUses: answer.toolUses.map((use) => ({ ...use, input: markObject(use.input) })),
        }),
  };
}
