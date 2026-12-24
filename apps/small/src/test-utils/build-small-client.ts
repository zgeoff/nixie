import { buildRPCLink } from '@heynixie/contract';
import type { ContractClient, ContractInputs, NixieLinkOptions } from '@heynixie/contract';
import type { OperationsOf } from '@heynixie/kernel';
import type { InputOf, ResultOf } from '@heynixie/kernel/test-utils';
import { createORPCClient } from '@orpc/client';
import type { buildSmall } from '../build-small.ts';

type SmallPlan = ReturnType<typeof buildSmall>['plan'];

type SmallOperations = OperationsOf<SmallPlan['features'], NonNullable<SmallPlan['services']>>;

type ActRequestOptions = Omit<ContractInputs['operations']['act'], 'operation' | 'input'>;

type Act = <Name extends keyof SmallOperations>(
  name: Name,
  input: InputOf<SmallOperations[Name]>,
  options?: ActRequestOptions,
) => Promise<ResultOf<SmallOperations[Name]>>;

export interface SmallClient {
  readonly act: Act;
  readonly session: ContractClient['session'];
}

// A client typed by the operations that the small distribution installs. The contract's own client is
// typed by the ones that the standard distribution installs.
export function buildSmallClient(options: NixieLinkOptions): SmallClient {
  const client = createORPCClient<ContractClient>(buildRPCLink(options));

  return {
    act: (name, input, actOptions) => runAct(client, name, input, actOptions),
    session: client.session,
  };
}

function runAct<Name extends keyof SmallOperations>(
  client: ContractClient,
  name: Name,
  input: InputOf<SmallOperations[Name]>,
  options?: ActRequestOptions,
): Promise<ResultOf<SmallOperations[Name]>>;

function runAct(
  client: ContractClient,
  name: string,
  input: unknown,
  options: ActRequestOptions = {},
): Promise<unknown> {
  return client.operations.act({ operation: name, input, ...options });
}
