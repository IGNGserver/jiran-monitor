import { localDayKey, isRangeScopeSelection, presetRangeWindow } from './dateRanges.js';

export function localEvidence(state) {
  return state?.modelEvidenceAvailable && state.desktopSettings?.hubMode === 'local' ? state.monitor : null;
}

export function filteredTraceModels(state, rows) {
  if (!state.traceOnly || !state.trace) return rows;
  return rows.filter(row => state.trace.models.get(row.key)?.attention);
}

function bounds(period, range, now) {
  if (isRangeScopeSelection({ period, customRange: range })) return [+new Date(range.from), +new Date(range.to)];
  const preset = presetRangeWindow(period, now);
  if (preset) return [+preset.from, +preset.to];
  const start = new Date(now.getFullYear(), now.getMonth(), period === 'month' ? 1 : now.getDate());
  return [period === 'allTime' ? 0 : +start, +now];
}

const sessionKey = row => JSON.stringify([row.client, row.sessionId]);
const aliasKey = row => [row.client, row.provider, row.declaredModel, row.observedModel];

export function summarize(rows) {
  const compared = rows.filter(r => r.metadataMatch != null).length;
  const differences = rows.filter(r => r.different);
  const changed = rows.some(r => r.changed);
  const status = differences.length ? 'different' : changed ? 'changed' : rows.some(r => r.alias) ? 'alias'
    : compared ? 'same' : rows.every(r => r.declaredModel) ? 'requested'
      : rows.every(r => r.observedModel) ? 'returnedOnly' : 'inconclusive';
  return { rows, compared, differences, status, attention: differences.length > 0 || changed,
    affected: new Set(differences.map(sessionKey)).size };
}

// A stream refresh can replace the entire period object without changing
// any of the evidence joins. Keep one current index and one chart index.
const indexes = new WeakMap();

// Time is filtered on individual turns, after assigning the original question
// number. An unknown endpoint is never matched to a tested route by model name.
export function buildTrace(state, period, now = new Date(), daily) {
  const data = localEvidence(state);
  if (!data?.enabled || period?.unresolved) return null;
  const prefs = state.prefs;
  const dates = daily && new Set(daily.map(day => day.date));
  const [from, to] = bounds(prefs.period, state.customRange, now);
  const sessions = new Map(Object.entries(period?.sessions || {}).map(([key, row]) => [sessionKey(row), { key, row }]));
  const slot = daily ? 'chart' : 'scope';
  const cached = indexes.get(data) || {};
  const identity = JSON.stringify([prefs.period, prefs.analysisClient, prefs.analysisModel, prefs.analysisProject,
    prefs.deviceFilter, state.customRange, localDayKey(now), dates && [...dates],
    Object.keys(period?.models || {}), [...sessions].map(([id, s]) => [id, s.key, Object.keys(s.row.models || {})])]);
  if (cached[slot]?.identity === identity) return cached[slot].trace;
  const aliases = new Set(data.aliases.map(a => JSON.stringify(a)));
  const last = new Map();
  const previousName = new Map();
  const byModel = new Map();
  const bySession = new Map();
  const events = [];
  function add(map, key, row) {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  }
  for (let i = data.records.length - 1; i >= 0; i--) {
    const raw = data.records[i];
    const session = sessions.get(sessionKey(raw));
    if (!session && !dates && sessions.size && !state.customRange) continue;
    if (prefs.analysisClient && raw.client !== prefs.analysisClient) continue;
    if (prefs.analysisProject && !session) continue;
    const model = raw.declaredModel || raw.observedModel;
    if (prefs.analysisModel && model !== prefs.analysisModel && raw.observedModel !== prefs.analysisModel) continue;
    const group = JSON.stringify([raw.client, raw.provider, model]);
    const prior = last.get(group);
    const previous = previousName.get(group);
    if (raw.observedModel) previousName.set(group, raw.observedModel);
    const changed = Boolean(prior && raw.systemFingerprint && prior !== raw.systemFingerprint);
    if (raw.systemFingerprint) last.set(group, raw.systemFingerprint);
    const day = localDayKey(new Date(raw.at));
    if (dates ? !dates.has(day) : !(raw.at >= from && raw.at <= to)) continue;
    const alias = aliases.has(JSON.stringify(aliasKey(raw)));
    // Some tools book usage to the response name. Surface evidence at that
    // existing row only when there is no corresponding requested-model row.
    const bucket = model && !Object.hasOwn(period?.models || {}, model) && raw.observedModel
      && Object.hasOwn(session?.row.models || {}, raw.observedModel) ? raw.observedModel : model;
    const row = { ...raw, day, model: bucket, changed, prior, alias, aliasKey: aliasKey(raw),
      different: raw.metadataMatch === false && !alias, sessionKey: session?.key };
    add(bySession, sessionKey(raw), row);
    if (bucket) add(byModel, bucket, row);
    if (changed || (row.different && previous !== raw.observedModel)) events.push(row);
  }
  for (const run of data.runs) {
    const at = Date.parse(run.createdAt);
    const day = localDayKey(new Date(at));
    if (!run.confirmed || prefs.analysisClient || prefs.analysisProject || (prefs.analysisModel && prefs.analysisModel !== run.model)) continue;
    if (dates ? dates.has(day) : at >= from && at <= to) events.push({ ...run, at, day, probe: true });
  }
  const metrics = new Map([...byModel].map(([key, rows]) => [key, summarize(rows.reverse())]));
  for (const event of events) {
    if (!event.probe) continue;
    const metric = metrics.get(event.model) || summarize([]);
    metric.attention = true;
    metric.confirmed = true;
    if (!metric.differences.length) metric.status = 'confirmed';
    metrics.set(event.model, metric);
  }
  const trace = { models: metrics, session: row => bySession.get(sessionKey(row))?.slice().reverse() || [],
    events: events.sort((a, b) => b.at - a.at), partial: data.partial, days: data.days };
  cached[slot] = { identity, trace };
  indexes.set(data, cached);
  return trace;
}
