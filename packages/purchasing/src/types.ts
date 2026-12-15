import type { Decision } from '@heynixie/core';

export interface PaymentMethod {
  id: string;
  kind: string;
  label: string;
}

export interface PaymentSource {
  methods: (merchant: string) => Promise<PaymentMethod[]>;
}

export interface Order {
  key: string;
  merchant: string;
  item: string;
  amount: number;
  method: PaymentMethod;
}

export interface Checkout {
  accepts: (merchant: string) => Promise<string[]>;
  pay: (order: Order) => Promise<{ confirmation: string }>;
}

export interface Budget {
  limitUnits: number;
  usedUnits: () => number;
  reserve: (key: string, amountUnits: number) => boolean;
  release: (key: string) => void;
}

export interface Verdict {
  decision: Decision;
  reason: string;
}
