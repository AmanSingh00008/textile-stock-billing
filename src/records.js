export function matchesSearch(query, values) {
  const text = values.join(' ').toLowerCase();
  return query.trim().toLowerCase().split(/\s+/).every((word) => text.includes(word));
}

export function searchLots(lots, query) {
  return lots.filter(({ id, name, shade }) => matchesSearch(query, [id, name, shade]));
}
