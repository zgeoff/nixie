import { phoneFeature } from '../phone/phone-feature';
import { reminderFeature } from '../reminder/reminder-feature';
import { walletFeature } from '../wallet/wallet-feature';
import { buildServerFeatures } from './build-server-features';

export const serverFeatures = buildServerFeatures([phoneFeature, reminderFeature, walletFeature]);
