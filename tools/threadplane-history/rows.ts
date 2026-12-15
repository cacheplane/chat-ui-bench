type Row = { id: string; role: string };
type Entry = Row & { text: string };

// Check only at explicit boundaries. No history walk in the streaming path.
export function audit(
  history: readonly Entry[],
  actual: readonly Entry[],
  rows: readonly Row[],
  measured: boolean
) {
  if (
    actual.length < history.length ||
    actual.length > history.length + 1 ||
    !rows.length ||
    (!measured && rows.length !== actual.length)
  )
    throw Error('Invalid row count');
  const positions = new Map<string, number>();
  actual.forEach(({ id, role, text }, i) => {
    const expected = history[i];
    if (
      !id ||
      positions.has(id) ||
      (expected
        ? expected.id !== id || expected.role !== role || expected.text !== text
        : role !== 'assistant')
    )
      throw Error('Unexpected runtime message at ' + i);
    positions.set(id, i);
  });
  let previous = -1;
  for (const { id, role } of rows) {
    const i = positions.get(id);
    if (i === undefined || previous >= i || actual[i]!.role !== role)
      throw Error('Unexpected mounted row ' + id);
    previous = i;
  }
}
