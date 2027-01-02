# Give the assistant a phone number

The assistant sends and reads texts with a number of its own, which you rent at Twilio. nixie
fetches new texts from Twilio itself, so Twilio needs no way to reach nixie. Twilio charges for the
number and for each text.

1. In the [Twilio Console](https://console.twilio.com), buy a number that can send and receive SMS.
   Read what Twilio asks of a sender in your country, such as a registration, because it can hold
   back your texts until you finish it.
2. Copy the Account SID, which starts with `AC`.
3. Make a standard API key. Twilio shows its secret once, so copy the secret now. Copy the key's SID
   too, which starts with `SK`.
4. On nixie's "Texts" page, press "Connect a number". Fill in "Phone number" with the country code,
   such as `+15550100002`. Fill in "Account SID", "API key SID" and "API key secret", then press
   "Connect".

   Check the number that the page shows. nixie reads texts that come from now on, and none from
   before.

5. Send the number a text from your phone. Then ask the assistant to read it. Expect: its words.

The assistant asks you before it texts a number that you don't know. To stop the question for one
person, add their number as "Known" on the "Places" page.

To change the key, press "Replace the key". To stop, press "Disconnect" and confirm with "Disconnect
it". Then release the number at Twilio, which charges for it until you do.
