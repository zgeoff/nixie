// What a tool says of the tab that holds a filled card: a picture or an act on it could show or
// send the card, so the guest refuses it until the payment ends
export const filledTabNotes = {
  tab:
    ' While a tab holds a card that wallet.pay filled, it returns FILLED_TAB for that tab until ' +
    'the payment ends, and computer.browser_read still reads the page.',
  screen:
    ' While a window shows a tab that holds a card that wallet.pay filled, it returns ' +
    'FILLED_TAB until the payment ends, and computer.browser_read still reads the page.',
} as const;
