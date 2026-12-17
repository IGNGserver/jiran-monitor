// mapRows normalizes absent prices to zero. A model reading only has a
// measured cost when its own map (device-wide or within a tool) says so.
export function reportedModelCosts(rows, costs) {
  return rows.map(row => costs?.[row.key] == null ? { ...row, cost: null } : row);
}
