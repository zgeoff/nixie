import { feature, operation } from '@heynixie/core';
import { z } from 'zod';

export interface FakeSite {
  host: string;
  title: string;
  acceptedKinds: string[];
}

export interface SubmittedOrder {
  key: string;
  host: string;
  item: string;
  amount: number;
  methodKind: string;
  confirmation: string;
}

export type OrderForm = Omit<SubmittedOrder, 'confirmation'>;

const page = z.object({ host: z.string(), title: z.string(), acceptedKinds: z.array(z.string()) });
const visitInput = z.object({ host: z.string() });

export function openFakeBrowser(sites: readonly FakeSite[], signal?: AbortSignal) {
  signal?.throwIfAborted();
  const submitted: SubmittedOrder[] = [];
  const state = { open: true };

  const getSite = (host: string): FakeSite => {
    if (!state.open) {
      throw new Error('browser is closed');
    }

    const site = sites.find((candidate) => candidate.host === host);

    if (!site) {
      throw new Error(`no page at ${host}`);
    }

    return site;
  };

  const visit = operation({
    help: 'Open a shop page by host and read its title and accepted payment kinds',
    example: { host: 'seed-shop.example' },
    input: visitInput,
    output: page,
    run: (input) => getSite(input.host),
  });

  return {
    feature: feature('browser', 'Open shop pages', { visit }),
    acceptedKinds: (host: string): string[] => {
      const known = sites.some((candidate) => candidate.host === host);

      return known ? getSite(host).acceptedKinds : [];
    },
    submit: (order: OrderForm): SubmittedOrder => {
      const site = getSite(order.host);

      if (!site.acceptedKinds.includes(order.methodKind)) {
        throw new Error(`${order.host} declined ${order.methodKind}`);
      }

      const prior = submitted.find((entry) => entry.key === order.key);

      if (prior) {
        return prior;
      }

      const receipt = { ...order, confirmation: `web-${submitted.length + 1}` };

      submitted.push(receipt);

      return receipt;
    },
    submitted: (): readonly SubmittedOrder[] => submitted,
    close: () => {
      state.open = false;
    },
  };
}

export type FakeBrowser = ReturnType<typeof openFakeBrowser>;
