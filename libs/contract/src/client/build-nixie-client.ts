import { createORPCClient } from '@orpc/client';
import type { NixieLinkOptions } from '../link/build-rpc-link.ts';
import { buildRPCLink } from '../link/build-rpc-link.ts';
import type {
  ContractClient,
  ContractInputs,
  InputOf,
  OperationName,
  ResultOf,
  WireActionResult,
} from '../types.ts';
import { openFile } from './open-file.ts';
import type { OpenedFile } from './open-file.ts';

export interface ActRequestOptions {
  readonly waitForOutcomeMs?: number;
  readonly presence?: ContractInputs['operations']['act']['presence'];
}

type Act = <Name extends OperationName>(
  name: Name,
  input: InputOf<Name>,
  options?: ActRequestOptions,
) => Promise<ResultOf<Name>>;

type Download = <Name extends OperationName>(name: Name, input: InputOf<Name>) => Promise<File>;

export interface NixieClient {
  // Runs an operation through your capability. Its input, done value and refusal are typed by the
  // operation; every other ending is a value too, never a thrown error.
  readonly act: Act;
  readonly download: Download;

  // A file's bytes, through the file route rather than an operation.
  readonly openFile: (fileID: string) => Promise<OpenedFile>;
  readonly list: ContractClient['operations']['list'];
  readonly digest: ContractClient['operations']['digest'];
  readonly follow: ContractClient['live']['follow'];
  readonly session: ContractClient['session'];
}

export function buildNixieClient(options: NixieLinkOptions): NixieClient {
  const client: ContractClient = createORPCClient<ContractClient>(buildRPCLink(options));

  return {
    act: (name, input, actOptions) => runAct(client, name, input, actOptions),
    download: (name, input) => client.operations.download({ operation: name, input }),
    openFile: (fileID) => openFile(options, fileID),
    list: client.operations.list,
    digest: client.operations.digest,
    follow: client.live.follow,
    session: client.session,
  };
}

// The wire answers every operation with one result shape; the generated types say what its value
// and refusal hold for the operation named.
function runAct<Name extends OperationName>(
  client: ContractClient,
  name: Name,
  input: InputOf<Name>,
  options?: ActRequestOptions,
): Promise<ResultOf<Name>>;

function runAct(
  client: ContractClient,
  name: string,
  input: unknown,
  options: ActRequestOptions = {},
): Promise<WireActionResult> {
  return client.operations.act({ operation: name, input, ...options });
}
