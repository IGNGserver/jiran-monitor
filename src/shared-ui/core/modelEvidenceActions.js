// Retired: the local paid audit editor and its API calls were removed.
//
// Kept as an inert binder so older boot code and tests can call it without
// exposing any endpoint request, secret input or authorize/stop action.

export function bindModelEvidence() {
  return () => {};
}
