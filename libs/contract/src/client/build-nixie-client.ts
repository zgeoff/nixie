import { createORPCClient } from '@orpc/client';
import type { NixieLinkOptions } from '../link/build-rpc-link.ts';
import { buildRPCLink } from '../link/build-rpc-link.ts';
import type {
  ActAnswerOf,
  ContractClient,
  ContractInputs,
  ContractOutputs,
  InputOf,
  OperationName,
  ResultOf,
  WireActionResult,
} from '../types.ts';
import { openFile } from './open-file.ts';
import type { OpenFileOptions, OpenedFile } from './open-file.ts';
import { uploadFile } from './upload-file.ts';
import type { UploadOptions, UploadedFile } from './upload-file.ts';

export interface ActRequestOptions {
  // Names this press, so a repeat acts no second time. Leave it out of a read.
  readonly clientActionID?: string;
  readonly waitForOutcomeMs?: number;
  readonly signal?: AbortSignal;

  // What the passkey answered to the options that session.askTap gave for this same input.
  readonly tap?: ContractInputs['operations']['act']['tap'];
}

type Act = <Name extends OperationName>(
  name: Name,
  input: InputOf<Name>,
  options?: ActRequestOptions,
) => Promise<ActAnswerOf<Name>>;

type Find = <Name extends OperationName>(
  name: Name,
  clientActionID: string,
) => Promise<ResultOf<Name> | null>;

type Download = <Name extends OperationName>(name: Name, input: InputOf<Name>) => Promise<File>;

export interface NixieClient {
  // Runs an operation through your capability. Its input, done value and refusal are typed by the
  // operation; every other ending is a value too, never a thrown error. An act that takes a passkey
  // tap answers so, and began nothing.
  readonly act: Act;

  // What this session's press became, or null when none began. It never acts.
  readonly find: Find;

  // Custom operations can return a file object with inline bytes.
  readonly download: Download;

  // Standard operations return file IDs. Use the file route to read their bytes.
  readonly openFile: (fileID: string, options?: OpenFileOptions) => Promise<OpenedFile>;

  // Gives nixie a file's bytes the same way. A message names the file by the ID it comes back with.
  readonly uploadFile: (file: File, options?: UploadOptions) => Promise<UploadedFile>;
  readonly list: ContractClient['operations']['list'];
  readonly follow: ContractClient['live']['follow'];

  // Says that the page holding this feed is on screen, and which thread it shows.
  readonly show: ContractClient['live']['show'];
  readonly session: ContractClient['session'];
}

export function buildNixieClient(options: NixieLinkOptions): NixieClient {
  const client: ContractClient = createORPCClient<ContractClient>(buildRPCLink(options));

  return {
    act: (name, input, actOptions) => runAct(client, name, input, actOptions),
    find: (name, clientActionID) => findAct(client, name, clientActionID),
    download: (name, input) => client.operations.download({ operation: name, input }),
    openFile: (fileID, opening) => openFile(options, fileID, opening),
    uploadFile: (file, uploadOptions) => uploadFile(options, file, uploadOptions),
    list: client.operations.list,
    follow: client.live.follow,
    show: client.live.show,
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
): Promise<ActAnswerOf<Name>>;

function runAct(
  client: ContractClient,
  name: string,
  input: unknown,
  options: ActRequestOptions = {},
): Promise<ContractOutputs['operations']['act']> {
  const { signal, ...request } = options;
  const transport = signal === undefined ? undefined : { signal };

  return client.operations.act({ operation: name, input, ...request }, transport);
}

function findAct<Name extends OperationName>(
  client: ContractClient,
  name: Name,
  clientActionID: string,
): Promise<ResultOf<Name> | null>;

function findAct(
  client: ContractClient,
  name: string,
  clientActionID: string,
): Promise<WireActionResult | null> {
  return client.operations.find({ operation: name, clientActionID });
}
