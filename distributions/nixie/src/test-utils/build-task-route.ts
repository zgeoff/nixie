import type { ScriptedFetch, ScriptedRequest } from '@heynixie/model-provider/test-utils';

// One provider API for a conversation and a task: a request whose prompt names the task gets the
// task's script, and every other request the conversation's.
export function buildTaskRoute(
  taskName: string,
  task: ScriptedFetch,
  conversation: ScriptedFetch,
): ScriptedFetch {
  const requests: ScriptedRequest[] = [];
  const marker = JSON.stringify(`You are "${taskName}", a task`).slice(1, -1);

  const send: ScriptedFetch['send'] = async (url, init) => {
    const body = await new Request(url, init).text();

    const scripted = body.includes(marker) ? task : conversation;

    requests.push({ url, headers: {}, body });

    return scripted.send(url, { ...init, body });
  };

  return { send, requests };
}
