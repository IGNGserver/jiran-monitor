'use strict';

// Only routing IDs cross into the click closure. Neither provider text nor
// renderer-supplied notification copy belongs on the system lock screen.
function createAccountNotifier({ Notification, translate, open }) {
  const seen = new Set();
  let generation = 0;
  const valid = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id);
  return {
    clear() { generation++; seen.clear(); },
    show(alert) {
      if (alert?.kind !== 'fingerprint_mismatch' || alert.state !== 'open') return false;
      const { accountId, alertId } = alert;
      if (!valid(accountId) || !valid(alertId) || seen.has(alertId) || !Notification?.isSupported()) return false;
      const current = generation;
      const notification = new Notification({
        title: translate('brand.name') + ' · ' + translate('accounts.mismatch'),
        body: translate('accounts.warning')
      });
      notification.once('click', () => {
        if (current === generation) open({ accountId, alertId });
      });
      notification.show();
      seen.add(alertId);
      if (seen.size > 512) seen.delete(seen.values().next().value);
      return true;
    }
  };
}
module.exports = { createAccountNotifier };
