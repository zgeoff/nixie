import type { Feature, HostPlan } from '@heynixie/kernel';
import type { NixieFeatures } from '../start/build-nixie-features.ts';
import { buildPictureBindings } from './build-picture-bindings.ts';
import { convertModelGrant } from './convert-model-grant.ts';
import { convertModelRule } from './convert-model-rule.ts';
import { isAccountProposal } from './is-account-proposal.ts';

type Upgrade = NonNullable<HostPlan<readonly Feature[]>['upgrade']>;

export function makeAccountUpgrade(built: NixieFeatures): Upgrade {
  return async (wired, expire, checks) => {
    const cards = await built.modelChoice.startImport(wired, 'access/questions');

    if (cards) {
      await expire([
        'models.connect',
        'models.disconnect',
        'models.choose',
        'models.read-sign-in',
        'images.connect',
        'images.disconnect',
        'images.change-settings',
        'images.draw',
        'recordings.connect',
        'recordings.disconnect',
        'recordings.change',
        'recordings.ask',
        'calls.connect',
        'calls.disconnect',
        'calls.change',
        'calls.ring',
        'calls.start',
      ]);

      await expire(
        [
          'rules.change',
          'rules.suggest',
          'rules.propose-mandate',
          'agents.create',
          'agents.clone',
          'agents.edit',
        ],
        isAccountProposal,
      );
    }

    const rules = await built.modelChoice.startImport(wired, 'access/rules');

    if (rules) {
      await built.ruling.upgradeEffects(wired, convertModelRule);
    }

    const agents = await built.modelChoice.startImport(wired, 'access/agents');

    if (agents) {
      await built.assistant.agents.upgradeOperations(wired, convertModelGrant);
    }

    await built.modelChoice.importText(wired, (id, place) => checks(id, 'models.connect', place));

    if (wired.hasFeature('images')) {
      const pictures = await built.imaging.readLegacy(wired);

      const converted = new Map<string, { provider: string; connectionID: string | null }>();

      for (const key of pictures) {
        const provider = key.provider === 'openai' ? 'openai-key' : key.provider;

        const imported = await built.modelChoice.importKey(
          wired,
          {
            ref: key.ref,
            catalogue: key.models,
            eventID: key.eventID,
            subjectID: key.subjectID,
            slot: `pictures/${key.provider}`,
            provider,
            purpose: 'pictures',
            from: 'images/provider-key/',
            actionID: null,
          },
          built.secretsService.transfer,
          (id, place) => checks(id, 'images.connect', place),
        );

        if (imported.kind === 'converted') {
          const binding = { provider, connectionID: imported.connectionID };

          converted.set(key.provider, binding);
        }
      }

      const renamed = await built.modelChoice.startImport(wired, 'choices/pictures');

      const bindings = buildPictureBindings(converted, renamed);

      if (bindings.size > 0) {
        await built.imaging.bindLegacy(wired, bindings);
      }
    }

    const speech = wired.hasFeature('calls') ? await built.calls.readLegacy(wired) : null;

    if (speech !== null) {
      const result = await built.modelChoice.importKey(
        wired,
        {
          ...speech,
          slot: 'live-speech',
          from: 'calls/speech-key/',
          provider: 'xai',
          purpose: 'live-speech',
        },
        built.secretsService.transfer,
        (id, place) => checks(id, 'calls.connect', place),
      );

      if (result.kind === 'converted' && result.connectionID !== null) {
        await built.calls.bindLegacy(wired, result.connectionID, result.permission);
      }
    }

    const old = wired.hasFeature('recordings') ? await built.recordings.readLegacy(wired) : null;

    if (old !== null) {
      const result = await built.modelChoice.importKey(
        wired,
        {
          ...old,
          slot: 'recordings',
          from: 'recordings/listener-key/',
          provider: 'gemini',
          purpose: 'recordings',
        },
        built.secretsService.transfer,
        (id, place) => checks(id, 'recordings.connect', place),
      );

      if (result.kind === 'converted' && result.connectionID !== null) {
        await built.recordings.bindLegacy(wired, result.connectionID);
      }
    }
  };
}
