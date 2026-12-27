import { confirmAction, copyText } from '../transport/index.js';
import { tr } from './viewContext.js';
import { MEMBER_CLIENTS, membershipEvidence } from './memberChecks.js';
import { isMembershipPage } from './modelFingerprintActions.js';

const label = key => tr('member.' + key);

export function memberActions(state, { render, showToast, promptForValue, change, refresh }) {
  let busy = false;
  let refreshing = false;
  const active = () => state.memberClient || 'antigravity';
  const current = () => membershipEvidence(state)?.memberChecks?.[active()];

  async function percentage(key) {
    const raw = await promptForValue(label(key), '');
    if (raw == null) return null;
    const text = raw.trim().replace(/[％%]$/, '').trim().replace(',', '.');
    if (!/^\d{1,3}(\.\d{1,3})?$/.test(text) || Number(text) > 100) {
      throw Object.assign(new Error(), { code: 'invalid_member_quota' });
    }
    return Number(text);
  }

  async function command(action, value) {
    if (busy) return;
    if (action === 'enable' && membershipEvidence(state)?.enabled === false) {
      busy = true;
      try { await change('enabled', true); await refresh(); }
      catch { showToast(label('error')); }
      finally { busy = false; }
      return;
    }
    // A refresh can wait on a worker. It must not swallow an immediate
    // menu selection. The monitor discards an out-of-date poll result.
    if (action === 'refresh') {
      if (refreshing || !isMembershipPage(state) || state.desktopSettings?.collectionPaused) return;
      refreshing = true;
      try { await refresh(); if (isMembershipPage(state)) showToast(label('refreshed')); }
      catch { if (isMembershipPage(state)) showToast(label('error')); }
      finally { refreshing = false; }
      return;
    }
    if (!current()) return;
    const client = active();
    const trial = current().pending;
    const stillHere = () => client === active() && current() && current().pending?.id === trial?.id;
    const send = (op, argument) => stillHere() && change('member', { client, op, value: argument, id: trial?.id });
    async function copy() {
      const text = current()?.pending?.prompt;
      if (!text) return;
      if (await copyText(text) === false) throw new Error();
      showToast(label('copied'));
    }
    busy = true;
    try {
      if (action === 'client' && MEMBER_CLIENTS.includes(value)) {
        state.memberClient = value;
        state.memberFilter = 'all';
        state.memberHistoryLimit = state.memberLimit = 6;
        return render();
      }
      if (action === 'filter' && ['all', 'breakdown', 'different', 'mixed'].includes(value)) {
        state.memberFilter = value;
        state.memberLimit = 6;
        return render();
      }
      if (action === 'more' || action === 'older') {
        const field = action === 'more' ? 'memberLimit' : 'memberHistoryLimit';
        state[field] = (state[field] || 6) + 20;
        return render();
      }
      if (action === 'forget') {
        if (await confirmAction(label('confirmForget'))) await send('forget');
      } else if (action === 'copy') {
        await copy();
      } else if (action === 'cancel') {
        await send('cancel');
      } else if (action === 'save' || action === 'paste') {
        if (!trial) return;
        const reply = action === 'paste' ? await promptForValue(label('answer'), '') : '';
        if (reply == null) return;
        if (action === 'paste') {
          const match = /^JIRAN-V1-([A-F0-9]{10})\s+[ABC]{6}$/.exec(reply.trim());
          if (!match || match[1] !== trial.id || reply.length > 100) return showToast(label('badAnswer'));
        }
        const after = trial.before !== null ? await percentage('afterPrompt') : null;
        if (after == null && trial.before !== null) return;
        await send('save', { reply: reply.trim(), after });
        const result = current()?.history[0];
        if (client === active() && result && !current().pending) {
          const score = result.marks ? result.marks.reduce((total, n) => total + n, 0) + '/6 · ' : '';
          showToast(score + label('saved'));
        }
      } else if (['begin', 'withQuota', 'quota'].includes(action)) {
        const before = action === 'begin' ? null : await percentage('beforePrompt');
        if (action !== 'begin' && before == null) return;
        await send(action === 'quota' ? 'quota' : 'begin', before);
        if (action !== 'quota' && active() === client) await copy();
      } else if (['model', 'effort', 'route'].includes(action)) {
        if (value === '__custom') {
          value = await promptForValue(label('modelPrompt'), current().model);
          if (value == null) return render();
          value = value.trim();
        }
        await send(action, value === '__none' ? '' : value);
      }
    } catch (error) {
      const specific = {
        invalid_member_answer: 'badAnswer', ambiguous_member_check: 'ambiguous',
        invalid_member_quota: 'badQuota', invalid_member_check: 'invalid',
        expired_member_check: 'expired', pending_member_check: 'pending'
      }[error.code];
      showToast(label(specific || 'error'));
      render({ quiet: true });
    } finally { busy = false; }
  }

  function bind(root) {
    root.addEventListener('click', event => {
      const target = event.target.closest('[data-member-action]');
      if (target) void command(target.dataset.memberAction);
    });
    root.addEventListener('change', event => {
      const field = event.target.closest('[data-member-choice]');
      if (field) void command(field.dataset.memberChoice, field.value);
    });
  }
  return { command, bind };
}
