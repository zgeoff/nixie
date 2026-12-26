import { controlRoutes } from '../harness/control-routes.ts';
import { postControl } from '../post-control.ts';
import type { ListenerContext } from './types.ts';

const route = controlRoutes.answerRecording;

export const answerRecordingAction = {
  name: 'answer-recording',
  summary:
    'Say what the stand-in for the service that listens to recordings answers each question with from now on. Only `local` has the stand-in',
  effect: 'write',
  input: route.input,
  data: route.output,
  run: (input: (typeof route.input)['_output'], ctx: ListenerContext) =>
    postControl(ctx.drivers.http, route, input),
} as const;
