import type { PaymentCards } from '@heynixie/wallet';
import { createService } from '../feature/create-service';

export const paymentCards = createService<PaymentCards>('payment cards');
