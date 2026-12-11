// Splits a search box entry for MongoDB text search.
// MongoDB finds nothing for a search made only of exclusions ("-venom"), so
// those are returned separately: the route finds what each one matches and
// leaves those comics out of everything else.
//   'spider -venom'  -> { text: 'spider -venom', exclude: [] }
//   '-venom'         -> { text: null, exclude: ['venom'] }
//   '-"first venom"' -> { text: null, exclude: ['"first venom"'] }
export function parseSearch(q) {
  const s = String(q ?? '').trim();
  if (!s) return { text: null, exclude: [] };
  const tokens = s.match(/-?"[^"]*"?|\S+/g) || [];
  const positive = tokens.filter(t => !t.startsWith('-') && t.replace(/"/g, '').trim());
  if (positive.length) return { text: s, exclude: [] };
  const exclude = tokens
    .map(t => t.slice(1))
    .filter(t => t.replace(/"/g, '').trim());
  return { text: null, exclude };
}
