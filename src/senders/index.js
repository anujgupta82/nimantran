'use strict';
/**
 * The email-sending method. On a Mac this is the Mail app (senders/mac-mail.js): the page lists Mail's
 * accounts in "Send from" and Mail sends the invite. Anywhere else there is no sender and the page says so.
 *
 * A sender exports:
 *   name
 *   async listAccounts() -> [{ account, email, fullName }]
 *   async send({ from: { email, name }, to: [email], subject, text, ics, review }) -> { message }
 */
const path = require('path');
const store = require('../store');

let sender;
if (process.platform === 'darwin' && !process.env.INVITE_NO_MAIL) {
  const { createMacMail, cleanOutbox } = require('./mac-mail');
  const outbox = path.join(store.DATA, 'outbox');
  cleanOutbox(outbox);
  sender = createMacMail({ outbox });
} else {
  sender = null;
}

module.exports = {
  getSender: () => sender,
  setSender: (s) => { sender = s; }, // used by the tests
};
