'use strict';
// Starts Nimantran at http://localhost:3210 (this Mac only).
const store = require('./store');
const { createApp } = require('./server');

createApp().listen(store.PORT, '127.0.0.1', () => store.log(`Nimantran: http://localhost:${store.PORT}`))
  .on('error', (e) => {
    store.log(e.code === 'EADDRINUSE' ? `Port ${store.PORT} is already in use: the utility is probably already running.` : e.message);
    process.exit(1);
  });
process.on('SIGTERM', () => process.exit(0));
process.on('SIGINT', () => process.exit(0));
