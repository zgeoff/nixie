export type {
  ClickedElement,
  ComputerFailureReason,
  ComputerFocus,
  ComputerChallenge,
  ComputerReply,
  FillRefusalReason,
  FillReply,
  FillReport,
  FillStage,
  PageDump,
  TakeoverNow,
  TakeoverTab,
} from '../../computer/computer-reply';

export {
  computerFailureReasons,
  computerReplySchema,
  fillRefusalReasons,
  fillStages,
} from '../../computer/computer-reply';

export type {
  ComputerAct,
  ComputerRequest,
  FillRole,
  ScreenAct,
  ScreenBinding,
} from '../../computer/computer-request';

export { cardFillRoles, computerRequestSchema, fillRoles } from '../../computer/computer-request';
export type { ComputerGuestFrame } from '../../computer/decode-computer-guest-frame';
export { decodeComputerGuestFrame } from '../../computer/decode-computer-guest-frame';
export { decodeComputerRequest } from '../../computer/decode-computer-request';
export type { ComputerHopRefuse } from '../../computer/encode-computer-message';
export { encodeComputerMessage } from '../../computer/encode-computer-message';

export type {
  CardFramesPicked,
  ComputerContentHop,
  ComputerCookieHop,
  ComputerHopFrame,
} from '../../computer/computer-hop-frame';

export type {
  AskCardFramesPicked,
  AskScan,
  AskScanCookies,
  AskScanText,
  ComputerGuestIO,
  ComputerGuestOptions,
  ComputerHandler,
  ComputerScanAsks,
} from '../../computer/run-computer-guest';

export { runComputerGuest } from '../../computer/run-computer-guest';
export type { SendVNCFrame } from '../../computer/run-computer-guest';
export type { VNCFrame } from '../../computer/vnc-frame';
export { vncChunkLimitBytes } from '../../computer/vnc-frame';
export { decodeVNCFrame } from '../../computer/decode-vnc-frame';
export { encodeVNCFrame } from '../../computer/encode-vnc-frame';
export type { MoneyTotal } from '../../computer/build-money-total';

export {
  buildMoneyTotal,
  collectSameMarkCurrencies,
  dollarMark,
  isSameMoney,
  parseMoneyTotal,
} from '../../computer/build-money-total';

export { parseMoneyAmount } from '../../computer/parse-money-amount';
export { findCurrencyDigits } from '../../computer/find-currency-digits';
