import { makeWorkerAnswer } from './make-worker-answer.ts';
import type { WorkerRequest } from './types.ts';

declare const self: Worker;
const answerRequest = makeWorkerAnswer();

self.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker takes no origin
  self.postMessage(answerRequest(event.data));
});
