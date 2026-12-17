// mapRows normalizes absent prices to zero. Check the original map for
// this scope before displaying a cost, including an explicit zero.
export function reportedCosts(rows, costs) {
  return rows.map(row => costs?.[row.key] == null ? { ...row, cost: null } : row);
}
