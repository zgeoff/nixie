import { isContractRunEnabled } from './is-contract-run-enabled';

// A test that sends only a credential an imp broker replaces, or names a model by the ID that
// only Anthropic's own endpoint takes, passes only behind an imp broker.
export function isBrokerRunEnabled(source: Readonly<Record<string, string | undefined>>): boolean {
  return isContractRunEnabled(source) && source['NIXIE_SDK_CONTRACT_BROKER'] === '1';
}
