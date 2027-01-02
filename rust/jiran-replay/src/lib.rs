//! Benchmark-only Node-API entry points. Never load these in a shipping host.
use jiran_usage_core::{collect, fold, Sessions};
use napi::{Error, Result};
use napi_derive::napi;
use serde::{de::DeserializeOwned, Serialize};

fn decode<T: DeserializeOwned>(input: &str) -> Result<T> {
    serde_json::from_str(input).map_err(|e| Error::from_reason(e.to_string()))
}

fn encode<T: Serialize>(value: T) -> Result<String> {
    serde_json::to_string(&value).map_err(|e| Error::from_reason(e.to_string()))
}

#[napi]
pub fn merge_batch(input: String) -> Result<String> {
    let periods = decode::<Vec<Vec<Sessions>>>(&input)?;
    encode(periods.iter().map(|maps| fold(maps)).collect::<Vec<_>>())
}

#[napi]
pub fn collect_batch(input: String) -> Result<String> {
    let periods = collect(decode(&input)?).map_err(Error::from_reason)?;
    encode(periods)
}

#[napi]
pub fn collect_report(input: String) -> Result<String> {
    let period = jiran_usage_core::collect_report(decode(&input)?).map_err(Error::from_reason)?;
    encode(period)
}
