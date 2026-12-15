import type { APIContext } from '@heynixie/api';
import { messageRecordKinds, sessionHooks } from '@heynixie/api';
import type { CallsContext } from '@heynixie/calls';
import {
  buildCallSessionHook,
  buildCallStepHooks,
  buildHangUpTool,
  buildRingTool,
  callMessageKinds,
  callToolGroup,
  callsProjection,
  createCallsProcedures,
  doNotDisturbProjection,
  hangUpToolName,
  redeemAudioTicket,
  ringToolName,
  startCallSweep,
} from '@heynixie/calls';
import type { ToolDefinition } from '@heynixie/tools/definition';
import invariant from 'tiny-invariant';
import { toolActions } from '../action/tool-actions';
import { toolGroup } from '../conversation/tool-group';
import { defineFeature } from '../feature/define-feature';
import type { CorePartValues } from '../part/server-part-values';
import { startCallsPart } from '../part/start-calls-part';
import type { Tools } from '../part/tools';
import type { AnyPartDeclaration } from '../types';

interface VoiceTools {
  readonly hangUp: ToolDefinition;
  readonly ring: ToolDefinition;
}

const runtime = defineFeature({
  id: 'voice',
  history: { projections: [callsProjection, doNotDisturbProjection] },
  provide: () => [toolGroup.provide(callToolGroup)],
  needs: ['inputs', 'context', 'speech', 'ring_delivery'],
  start: async (parts) => {
    const inputs = parts.get('inputs');
    const context = parts.get('context');

    const calls = startCallsPart(
      inputs,
      context,
      parts.get('speech').layer,
      parts.get('ring_delivery'),
    );

    const voice = calls.voice;

    invariant(voice !== null);

    const earlier = sessionHooks.list();
    const earlierMessageKinds = messageRecordKinds.list();

    sessionHooks.set([...earlier, buildCallSessionHook(calls)]);
    messageRecordKinds.set([...earlierMessageKinds, ...callMessageKinds]);

    await inputs.work.defer(() => {
      sessionHooks.set(earlier);
      messageRecordKinds.set(earlierMessageKinds);
    });

    const hooks = buildCallStepHooks(calls);

    await inputs.work.defer(() => hooks.clearSpeech?.());

    return {
      context: calls,
      fake: parts.get('speech').fake,
      procedures: { calls: (api: APIContext) => createCallsProcedures(calls, api) },
      redeemAudioTicket: (ticket: string, identityID: string) =>
        redeemAudioTicket(calls, ticket, identityID),
      startSweep: () => startCallSweep(calls),
      bindTools: (tools: Tools) => {
        if (calls.speech !== null) {
          bindSpeechTools(calls, tools);
        }

        return hooks;
      },
      hangUp: buildHangUpTool(() => calls, context.apiContext),
      ring: buildRingTool(() => calls, voice.rings_per_hour),
    };
  },
  publish: [
    toolActions.callTools.fromRuntime<VoiceTools>((voice) => voice.hangUp),
    toolActions.ringTools.fromRuntime<VoiceTools>((voice) => voice.ring),
  ],
});

export const voiceFeature = {
  ...runtime,
  services: [
    {
      name: 'voice_steps',
      feature: 'voice',
      needs: ['voice', 'tools'],
      start: (reader) => Promise.resolve(reader.get('voice').bindTools(reader.get('tools'))),
    },
    {
      name: 'calls_sweep',
      feature: 'voice',
      needs: ['server_parts', 'runners', 'voice'],
      start: async (reader) => {
        const sweep = reader.get('voice').startSweep();

        await reader.get('server_parts').cleanup.defer(() => sweep.stop());
      },
    },
  ] satisfies readonly AnyPartDeclaration<
    CorePartValues & { voice: Awaited<ReturnType<typeof runtime.part.start>> }
  >[],
};

function bindSpeechTools(calls: CallsContext, tools: Tools): void {
  const direct = tools.definitions
    .filter(
      (tool) =>
        tool.execution === 'direct' &&
        tool.name !== ringToolName &&
        (tool.loaded === true ||
          tool.name === 'log.read' ||
          tool.name === 'task.start' ||
          tool.name.startsWith('calendar.') ||
          tool.name.startsWith('time.')),
    )
    .map((tool) => tool.name);

  direct.push(hangUpToolName);

  calls.runtime.readTools = () => tools.endpoint.readDeclarations?.(direct) ?? Promise.resolve([]);
}
