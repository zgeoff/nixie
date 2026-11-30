import type { ReactNode } from 'react';

const providerKeepsLine = 'The model provider keeps anything nixie already sent it.';

export function ForgetProviderLine(): ReactNode {
  return <p>{providerKeepsLine}</p>;
}
