interface Method {
  id: string;
  kind: string;
  label: string;
}

interface MerchantOrder {
  key: string;
  merchant: string;
  item: string;
  amount: number;
  method: Method;
}

export interface MerchantCharge {
  key: string;
  item: string;
  amount: number;
  method: string;
}

export interface FakeMerchantOptions {
  host: string;
  account: Method;
  acceptedKinds: string[];
  declineAboveUnits?: number;
}

// The source and checkout match the purchasing ports by shape, so this fixture depends on no feature.
export function openFakeMerchant(options: FakeMerchantOptions) {
  const charges: MerchantCharge[] = [];
  const state = { open: true };

  const checkOpen = (): void => {
    if (!state.open) {
      throw new Error('merchant connection is closed');
    }
  };

  const charge = (order: MerchantOrder): { confirmation: string } => {
    checkOpen();

    if (order.merchant !== options.host || !options.acceptedKinds.includes(order.method.kind)) {
      throw new Error(`${options.host} declined ${order.method.kind}`);
    }

    if (options.declineAboveUnits !== undefined && order.amount > options.declineAboveUnits) {
      throw new Error(`${options.host} declined an amount of ${order.amount}`);
    }

    if (!charges.some((entry) => entry.key === order.key)) {
      charges.push({
        key: order.key,
        item: order.item,
        amount: order.amount,
        method: order.method.id,
      });
    }

    return { confirmation: `merchant-${order.key}` };
  };

  return {
    source: {
      methods: async (merchant: string): Promise<Method[]> => {
        await Promise.resolve();

        checkOpen();

        return merchant === options.host ? [options.account] : [];
      },
    },
    checkout: {
      accepts: async (merchant: string): Promise<string[]> => {
        await Promise.resolve();

        checkOpen();

        return merchant === options.host ? options.acceptedKinds : [];
      },
      pay: async (order: MerchantOrder): Promise<{ confirmation: string }> => {
        await Promise.resolve();

        return charge(order);
      },
    },
    charges: (): readonly MerchantCharge[] => charges,
    close: () => {
      state.open = false;
    },
  };
}

export type FakeMerchant = ReturnType<typeof openFakeMerchant>;
