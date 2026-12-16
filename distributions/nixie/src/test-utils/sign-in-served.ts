import type { ContractClient } from '@heynixie/contract';
import invariant from 'tiny-invariant';
import type { NixieRunning } from '../start-nixie.ts';
import { buildServedClient } from './build-served-client.ts';

// Enrols a bearer device through the served API with a code from the operator's host client.
export async function signInServed(started: NixieRunning): Promise<ContractClient> {
  invariant(started.url !== null, 'the host did not serve');

  const issued = await started.hostClient().call('devices.issue-operator-code', {});

  invariant(issued.kind === 'done', 'the operator code was refused');

  const enrolled = await buildServedClient(started.url, null).sessions.enrol({
    clientActionID: crypto.randomUUID(),
    code: issued.value.code,
    deviceName: 'Test laptop',
    tokenDelivery: 'bearer',
  });

  invariant(enrolled.token !== undefined, 'the enrolment sent no bearer token');

  return buildServedClient(started.url, enrolled.token);
}
