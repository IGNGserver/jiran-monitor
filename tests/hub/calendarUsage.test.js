'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createFleetReadModel } = require('../../src/hub/fleetReadModel');
const { createUsageRangeService } = require('../../src/hub/usageRange');
const { computePeriodWindows } = require('../../src/shared/fleetTimeZone');

const zone = 'Asia/Shanghai';

function period(tokens) {
  return {
    totalTokens: tokens, costUsd: tokens / 10, outputTokens: 1,
    clients: { codex: tokens }, models: { model: tokens },
    clientCosts: { codex: tokens / 10 }, modelCosts: { model: tokens / 10 },
    clientOutputs: { codex: 1 }, modelOutputs: { model: 1 },
    clientModels: { codex: { model: tokens } }, clientModelCosts: { codex: { model: tokens / 10 } }
  };
}

function row(date, tokens) {
  const item = { tokens, cost: tokens / 10, outputTokens: 1, tokenComponentsAvailable: true };
  return { date, ...item, perClient: { codex: item }, perModel: { model: item },
    facts: [{ date, client: 'codex', model: 'model', ...item }] };
}

function device(deviceId, today, month, daily, now = new Date()) {
  return {
    deviceId, updatedAt: now.toISOString(), periodWindows: computePeriodWindows(now, zone),
    periods: { today: period(today), month: period(month) },
    history: { daily, monthly: [] }
  };
}

function setup(t, date) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(date + 'T12:00:00+08:00') });
  const store = { listDeviceRecords: async () => [] };
  const fleet = createFleetReadModel({ store, timeZone: zone });
  const { getUsageRange } = createUsageRangeService({
    store, getStats: fleet.usage, getHistory: fleet.calendarRange, resolvedFleetTimeZone: zone
  });
  return { fleet, range: (startDate, endDate = date, hours = {}) => getUsageRange({ startDate, endDate, ...hours }) };
}

test('a cross-year week replaces the open day per device and preserves offline peers', async t => {
  const { fleet, range } = setup(t, '2027-01-01');
  const day = '2027-01-01';
  const monday = '2026-12-28';
  fleet.put(device('a', 40, 40, [row(monday, 100), row(day, 20)]));
  fleet.put(device('b', 10, 10, [row(day, 30)]));
  fleet.put(device('offline', 50, 50, [row('2026-12-31', 50)], new Date('2026-12-31T06:00Z')));
  const stats = await fleet.usage();
  assert.equal(stats.periods.today.totalTokens, 70);
  assert.equal(stats.periods.month.totalTokens, 70);
  assert.equal((await range(day)).totalTokens, 70);
  const week = await range(monday);
  assert.equal(week.totalTokens, 220);
  assert.equal(week.costUsd, 22);
  assert.equal(week.outputTokens, 4);
  assert.equal(week.clientOutputs.codex, 4);
  assert.equal(week.modelOutputs.model, 4);
  assert.equal(week.clientModels.codex.model, 220);
  assert.equal(week.clientModelCosts.codex.model, 22);
  assert.equal((await range(monday, '2026-12-31')).totalTokens, 150);
  assert.equal((await fleet.history()).document.daily.at(-1).tokens, 50, 'archive remains immutable');
  fleet.put(device('a', 45, 45, [row(monday, 100), row(day, 20)]));
  assert.equal((await range(monday)).totalTokens, 225, 'live tick without history revision');
  fleet.put(device('a', 45, 45, [row(monday, 100), row(day, 45)]));
  assert.equal((await range(monday)).totalTokens, 225, 'catch-up never counts twice');
});

test('month uses complete daily evidence but never drops a larger producer snapshot', async t => {
  const { fleet, range } = setup(t, '2027-02-02');
  const start = '2027-02-01';
  const daily = [row(start, 100), row('2027-02-02', 20)];
  fleet.put(device('a', 40, 120, daily));
  assert.equal((await fleet.usage({ summary: true })).periods.month.totalTokens, 140);
  assert.equal((await fleet.device('a')).periods.month.clients.codex, 140);
  assert.equal((await range(start)).totalTokens, 140);
  fleet.put(device('a', 40, 200, daily.slice(1)));
  assert.equal((await fleet.usage()).periods.month.totalTokens, 200);
  assert.equal((await range(start)).totalTokens, 200);
  assert.equal((await range('2027-02-02')).totalTokens, 40);
});

test('Monday without an archived day uses live data, partial hours never acquire a live whole day', async t => {
  const { fleet, range } = setup(t, '2027-02-08');
  const day = '2027-02-08';
  fleet.put(device('a', 40, 110, []));
  assert.equal((await range(day)).totalTokens, 40);
  assert.equal((await range(day, day, { startHour: 2, endHour: 3 })).totalTokens, 0);
  assert.equal((await range('2027-02-01', '2027-02-07')).totalTokens, 0);
});

test('serial scans on the first of a month keep the newer higher reading', async t => {
  const { fleet, range } = setup(t, '2027-01-01');
  fleet.put(device('a', 35, 40, [row('2027-01-01', 30)]));
  const { periods } = await fleet.usage();
  assert.equal(periods.today.totalTokens, periods.month.totalTokens);
  assert.equal((await range('2026-12-28')).totalTokens, 40);
});
