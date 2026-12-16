import type {
  ContractRouterClient,
  InferContractRouterInputs,
  InferContractRouterOutputs,
} from '@orpc/contract';
import type { contract } from './contract/contract.ts';

export type ContractClient = ContractRouterClient<typeof contract>;

export type ContractInputs = InferContractRouterInputs<typeof contract>;

export type ContractOutputs = InferContractRouterOutputs<typeof contract>;

export type Message = ContractOutputs['conversation']['read']['messages'][number];
