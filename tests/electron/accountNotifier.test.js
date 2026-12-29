'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createAccountNotifier } = require('../../src/electron/accountNotifier');

test('notifications use fixed localized copy, validate IDs, deduplicate and expire on Hub changes', () => {
  const opened = [];
  const shown = [];
  class Notification extends EventEmitter {
    static isSupported() { return true; }
    constructor(options) { super(); this.options = options; }
    show() { shown.push(this); }
  }
  const notifier = createAccountNotifier({ Notification, translate: key => key, open: target => opened.push(target) });
  const alert = { alertId: 'abc', accountId: 'one', kind: 'fingerprint_mismatch', state: 'open', message: 'never-copy' };
  for (const patch of [{ accountId: '../a' }, { alertId: 'a'.repeat(129) }, { state: 'closed' }, { kind: 'other' }]) {
    assert.equal(notifier.show({ ...alert, ...patch }), false);
  }
  assert.equal(notifier.show(alert), true);
  assert.equal(notifier.show(alert), false);
  assert.deepEqual(shown[0].options, { title: 'brand.name · accounts.mismatch', body: 'accounts.warning' });
  shown[0].emit('click');
  notifier.show({ ...alert, alertId: 'two' });
  notifier.clear();
  shown[1].emit('click');
  assert.deepEqual(opened, [{ accountId: 'one', alertId: 'abc' }]);
});
