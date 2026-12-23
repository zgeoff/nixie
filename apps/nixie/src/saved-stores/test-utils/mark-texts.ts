import type { ScriptedReply } from '@heynixie/agent/test-utils';
import type { JsonObject, JsonValue } from '@heynixie/kernel';
import { STORY_MARK } from './constants.ts';
import type { StoryNixie } from './types.ts';

// The same nixie, with the story's own word at both ends of each text that the user or the model
// writes or a failure gives, so even a text cut short is found in a line of the log.
export function markTexts(nixie: StoryNixie): StoryNixie {
  return {
    ...nixie,
    act: (operation, input) => nixie.act(operation, markValue(input)),
    actAs: (caller, operation, input) => nixie.actAs(caller, operation, markValue(input)),
    actOn: (sessionID, operation, input, presence) =>
      nixie.actOn(sessionID, operation, markValue(input), presence),
    upload: (file) => nixie.upload({ ...file, name: markFileName(file.name) }),
    failWorker: (name, reason) => nixie.failWorker(name, markText(reason)),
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

// A text that holds the word already stays whole, such as a file whose first line must keep its place.
function markText(text: string): string {
  return text.includes(STORY_MARK) ? text : `${STORY_MARK} ${text} ${STORY_MARK}`;
}

function isList(value: JsonValue): value is readonly JsonValue[] {
  return Array.isArray(value);
}

function markObject(value: JsonObject): JsonObject {
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, markValue(item)]));
}

// nixie keeps only what follows the last slash of a name, so the word goes there.
function markFileName(name: string): string {
  const start = name.lastIndexOf('/') + 1;
  const own = name.slice(start);

  return own.includes(STORY_MARK) ? name : `${name.slice(0, start)}${STORY_MARK}-${own}`;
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
