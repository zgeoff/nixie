import { collectToolActions } from '../action/collect-tool-actions';
import { mergeConnectors } from '../action/merge-connectors';
import { toolActions } from '../action/tool-actions';
import { addCodingConnectors } from '../coding/add-coding-connectors';
import { addComputerConnector } from '../computer/add-computer-connector';
import { collectPublications } from '../feature/collect-publications';
import type { RuntimeFeature } from '../feature/types';
import { addLogForget } from '../forget/add-log-forget';
import { buildImageForgetTool } from '../forget/build-image-forget-tool';
import { buildLogForgetTool } from '../forget/build-log-forget-tool';
import { addGoogleConnectors } from '../google/add-google-connectors';
import { addMailConnectors } from '../mail/add-mail-connectors';
import { buildServerMailContext } from '../mail/build-server-mail-context';
import { buildActions } from '../test-utils/build-actions';
import type { AnyPartDeclaration } from '../types';
import type { ServerPartValues } from './server-part-values';

export function buildActionsPart(
  features: readonly RuntimeFeature[],
): AnyPartDeclaration<ServerPartValues> {
  const actionPublications = collectPublications(features, Object.values(toolActions));

  return {
    name: 'actions',
    needs: ['inputs', 'context'],
    needsIfEnabled: [
      'computer',
      'google_tools',
      ...new Set(actionPublications.map((publication) => publication.name)),
    ],
    start: (parts) => {
      const options = parts.get('inputs').options;
      const apiContext = parts.get('context').apiContext;

      const actions = buildActions(apiContext, {
        log: options.log,
        ownerName: options.config.owner.name,
        testProviderURL: NIXIE_TEST_BUILD ? (options.harness?.providerURL ?? null) : null,
      });

      const withForget = addLogForget(
        actions,
        buildLogForgetTool(apiContext),
        buildImageForgetTool(apiContext),
      );

      const withComputer = addComputerConnector(withForget, parts.find('computer'));
      const withCoding = addCodingConnectors(withComputer, parts.get('context').coding);
      const mail = parts.get('context').mail;
      const mailContext = buildServerMailContext(mail, apiContext, options.log);
      const withMail = addMailConnectors(withCoding, mail, mailContext);
      const withGoogle = addGoogleConnectors(withMail, parts.find('google_tools')?.actions ?? null);

      const contributions = actionPublications.flatMap((publication) =>
        publication.collect(parts.find),
      );

      const { connectors, ...featureTools } = collectToolActions(contributions);

      return Promise.resolve({
        ...withGoogle,
        connectors: mergeConnectors(withGoogle.connectors, connectors),
        featureTools,
      });
    },
  };
}
