//! Offline experiments on canonical inputs. No storage, clock, network or credentials.
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};

type Counters = IndexMap<String, u64>;
type Amounts = IndexMap<String, f64>;
pub type Sessions = IndexMap<String, Session>;

fn disabled(flag: &bool) -> bool {
    !flag
}

/// Only normalized rows enter this boundary. In particular times are UTC ISO
/// strings, token counts are integers and output already includes reasoning.
#[derive(Clone, Debug, Default, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Session {
    client: String,
    session_id: String,
    total_tokens: u64,
    cost_usd: f64,
    message_count: u64,
    input_tokens: u64,
    output_tokens: u64,
    cache_read_tokens: u64,
    cache_write_tokens: u64,
    reasoning_tokens: u64,
    started_at: String,
    last_used_at: String,
    project_id: String,
    project_label: String,
    models: Counters,
    model_costs: Amounts,
    credits: f64,
    model_credits: Amounts,
    providers: Counters,
    #[serde(default, skip_serializing_if = "disabled")]
    archived: bool,
    #[serde(default, skip_serializing_if = "disabled")]
    estimated: bool,
}

fn add_map<T: Copy + Default + std::ops::AddAssign>(
    to: &mut IndexMap<String, T>,
    from: &IndexMap<String, T>,
) {
    for (name, value) in from {
        *to.entry(name.clone()).or_default() += *value;
    }
}

impl Session {
    fn add(&mut self, other: &Self) {
        self.total_tokens += other.total_tokens;
        self.cost_usd += other.cost_usd;
        self.message_count += other.message_count;
        self.input_tokens += other.input_tokens;
        self.output_tokens += other.output_tokens;
        self.cache_read_tokens += other.cache_read_tokens;
        self.cache_write_tokens += other.cache_write_tokens;
        self.reasoning_tokens += other.reasoning_tokens;
        self.credits += other.credits;
        self.archived &= other.archived;
        self.estimated |= other.estimated;
        if !other.started_at.is_empty()
            && (self.started_at.is_empty() || other.started_at < self.started_at)
        {
            self.started_at.clone_from(&other.started_at);
        }
        if other.last_used_at > self.last_used_at {
            self.last_used_at.clone_from(&other.last_used_at);
        }
        if self.project_id.is_empty() && !other.project_id.is_empty() {
            self.project_id.clone_from(&other.project_id);
            self.project_label.clone_from(&other.project_label);
        } else if self.project_id == other.project_id && self.project_label.is_empty() {
            self.project_label.clone_from(&other.project_label);
        }
        add_map(&mut self.models, &other.models);
        add_map(&mut self.model_costs, &other.model_costs);
        add_map(&mut self.model_credits, &other.model_credits);
        add_map(&mut self.providers, &other.providers);
    }
}

fn merge(output: &mut Sessions, key: &str, row: &Session) {
    if let Some(previous) = output.get_mut(key) {
        previous.add(row);
    } else {
        output.insert(key.to_owned(), row.clone());
    }
}

/// A host can batch a full read or just the affected keys from its immutable
/// device snapshots. Preserve insertion order and leave JS display rounding
/// until every contribution has been seen.
pub fn fold(devices: &[Sessions]) -> Sessions {
    let mut result = Sessions::new();
    for device in devices {
        for (key, session) in device {
            merge(&mut result, key, session);
        }
    }
    result
}

/// A deliberately narrow input: one timestamped message per row. Grouped
/// session totals spanning multiple days cannot be allocated to these windows.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Message {
    client: String,
    session_id: String,
    model: String,
    provider: String,
    #[serde(default)]
    project_id: String,
    #[serde(default)]
    project_label: String,
    #[serde(default)]
    timestamp: String,
    input: u64,
    output: u64,
    reasoning: u64,
    cache_read: u64,
    cache_write: u64,
    #[serde(alias = "cost")]
    cost_usd: f64,
    #[serde(default)]
    credits: f64,
    message_count: u64,
    merged_clients: Option<Vec<String>>,
    performance: Option<Performance>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Performance {
    total_duration_ms: u64,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Period {
    total_tokens: u64,
    output_tokens: u64,
    cache_read_tokens: u64,
    cache_write_tokens: u64,
    cost_usd: f64,
    clients: Counters,
    client_costs: Amounts,
    client_credits: Amounts,
    client_cache_reads: Counters,
    client_cache_writes: Counters,
    client_outputs: Counters,
    client_models: IndexMap<String, Counters>,
    client_model_costs: IndexMap<String, Amounts>,
    client_model_credits: IndexMap<String, Amounts>,
    model_costs: Amounts,
    model_cache_reads: Counters,
    model_cache_writes: Counters,
    model_outputs: Counters,
    models: Counters,
    sessions: Sessions,
}

fn record_amount<T: Copy + Default + PartialOrd + std::ops::AddAssign>(
    map: &mut IndexMap<String, T>,
    key: &str,
    value: T,
) {
    if value > T::default() {
        *map.entry(key.to_owned()).or_default() += value;
    }
}

impl Period {
    fn record(&mut self, key: &str, row: &Session) {
        self.total_tokens += row.total_tokens;
        self.output_tokens += row.output_tokens;
        self.cache_read_tokens += row.cache_read_tokens;
        self.cache_write_tokens += row.cache_write_tokens;
        self.cost_usd += row.cost_usd;
        *self.clients.entry(row.client.clone()).or_default() += row.total_tokens;
        let client = &row.client;
        record_amount(&mut self.client_costs, client, row.cost_usd);
        record_amount(&mut self.client_credits, client, row.credits);
        record_amount(&mut self.client_cache_reads, client, row.cache_read_tokens);
        record_amount(
            &mut self.client_cache_writes,
            client,
            row.cache_write_tokens,
        );
        record_amount(&mut self.client_outputs, client, row.output_tokens);
        add_map(
            self.client_models.entry(client.clone()).or_default(),
            &row.models,
        );
        if row.cost_usd > 0.0 {
            add_map(
                self.client_model_costs.entry(client.clone()).or_default(),
                &row.model_costs,
            );
        }
        if row.credits > 0.0 {
            add_map(
                self.client_model_credits.entry(client.clone()).or_default(),
                &row.model_credits,
            );
        }
        add_map(&mut self.model_costs, &row.model_costs);
        for model in row.models.keys() {
            record_amount(&mut self.model_cache_reads, model, row.cache_read_tokens);
            record_amount(&mut self.model_cache_writes, model, row.cache_write_tokens);
            record_amount(&mut self.model_outputs, model, row.output_tokens);
        }
        add_map(&mut self.models, &row.models);
        merge(&mut self.sessions, key, row);
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Batch {
    month_start: String,
    today_start: String,
    until: String,
    messages: Vec<Message>,
}

fn session(m: Message) -> Result<(String, Session), &'static str> {
    if !matches!(m.client.as_str(), "codex" | "claude")
        || m.session_id.is_empty()
        || m.model.is_empty()
        || m.message_count == 0
        || m.merged_clients.is_some()
        || m.performance.is_some_and(|p| p.total_duration_ms > 0)
        || m.cost_usd < 0.0
        || m.credits < 0.0
    {
        return Err("unsupported session");
    }
    let output = m.output + m.reasoning;
    let tokens = m.input + output + m.cache_read + m.cache_write;
    if tokens == 0 {
        return Err("empty message");
    }
    let key = format!("{}:{}", m.client, m.session_id);
    let mut row = Session {
        client: m.client,
        session_id: m.session_id,
        total_tokens: tokens,
        cost_usd: m.cost_usd,
        credits: m.credits,
        message_count: m.message_count,
        input_tokens: m.input,
        output_tokens: output,
        reasoning_tokens: m.reasoning,
        cache_read_tokens: m.cache_read,
        cache_write_tokens: m.cache_write,
        started_at: String::new(),
        last_used_at: m.timestamp,
        project_id: m.project_id,
        project_label: m.project_label,
        ..Session::default()
    };
    if !m.provider.is_empty() {
        row.providers.insert(m.provider, tokens);
    }
    if m.cost_usd > 0.0 {
        row.model_costs.insert(m.model.clone(), m.cost_usd);
    }
    if m.credits > 0.0 {
        row.model_credits.insert(m.model.clone(), m.credits);
    }
    row.models.insert(m.model, tokens);
    Ok((key, row))
}

// A grouped CLI report already represents one specific window. Never
// redistribute it across windows using the session's last activity.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    group_by: String,
    entries: Vec<Message>,
}

pub fn collect_report(report: Report) -> Result<Period, &'static str> {
    if report.group_by != "client,session,model" || report.entries.is_empty() {
        return Err("unsupported report");
    }
    let mut result = Period::default();
    for message in report.entries {
        let (key, row) = session(message)?;
        result.record(&key, &row);
    }
    Ok(result)
}

pub fn collect(batch: Batch) -> Result<[Period; 3], &'static str> {
    let mut periods = [Period::default(), Period::default(), Period::default()];
    if batch.month_start > batch.today_start || batch.today_start >= batch.until {
        return Err("invalid window");
    }
    for m in batch.messages {
        if m.timestamp.len() != 24
            || !m.timestamp.ends_with('Z')
            || m.timestamp >= batch.until
            || m.message_count != 1
        {
            return Err("unsupported message");
        }
        let (key, row) = session(m)?;
        if row.last_used_at >= batch.today_start {
            periods[0].record(&key, &row);
        }
        if row.last_used_at >= batch.month_start {
            periods[1].record(&key, &row);
        }
        periods[2].record(&key, &row);
    }
    Ok(periods)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn live_wins_in_both_orders_without_mutation() {
        let map = |archived, project: &str| {
            Sessions::from([(
                "codex:s".into(),
                Session {
                    archived,
                    project_id: project.into(),
                    total_tokens: 4,
                    ..Session::default()
                },
            )])
        };
        for live_first in [true, false] {
            let inputs = [map(!live_first, "first"), map(live_first, "last")];
            let before = inputs.clone();
            let output = fold(&inputs);
            assert!(!output["codex:s"].archived);
            assert_eq!(output["codex:s"].project_id, "first");
            assert_eq!(output["codex:s"].total_tokens, 8);
            assert_eq!(inputs, before);
        }
        assert!(fold(&[map(true, "a"), map(true, "b")])["codex:s"].archived);
    }
}
