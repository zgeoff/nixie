import invariant from 'tiny-invariant';
import type { NixieHost } from '../start/open-nixie-host.ts';

// A choice of the first model at a provider that the test connected.
export async function readTestChoice(you: Pick<NixieHost['you'], 'act'>, providerID: string) {
  const read = await you.act('models.read', {});

  invariant(read.kind === 'done', () => `the models read ended ${JSON.stringify(read)}`);

  const account = read.value.connections.find((shown) => shown.provider === providerID);
  const model = read.value.providers.find((shown) => shown.id === providerID)?.models[0];

  invariant(account !== undefined && model !== undefined, `${providerID} is connected`);

  return { connectionID: account.connectionID, provider: providerID, model: model.id };
}
