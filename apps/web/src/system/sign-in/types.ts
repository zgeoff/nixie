import type { ContractInputs, ContractOutputs } from '@heynixie/contract';

// What an outside service sent this browser back with.
export type SignInReturn = ContractInputs['session']['finishSignIn'];

export type FinishedSignIn = ContractOutputs['session']['finishSignIn'];

// Finishes the sign-in that this page came back from. It asks nixie once and gives that answer from
// then on, after a lock too, unless nixie gave none or says to try again.
export type FinishSignIn = () => Promise<FinishedSignIn>;
