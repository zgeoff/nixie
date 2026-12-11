import { network } from '@heynixie/mock-server';
import { http } from 'msw';
import type { ScriptedAnswer, ScriptedModelAPI } from './build-scripted-model-api';
import { buildScriptedModelAPI } from './build-scripted-model-api';

// Answers every POST to https://loop-model.test, the base URL of the mock request frame, for the
// rest of the test.
export function serveScriptedModelAPI(answers: readonly ScriptedAnswer[]): ScriptedModelAPI {
  const api = buildScriptedModelAPI(answers);

  network.use(http.post('https://loop-model.test/*', (info) => api.answerRequest(info.request)));

  return api;
}
