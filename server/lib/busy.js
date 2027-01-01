// AI calls that are running now, by name and comic. The page already stops a double
// click; this also covers a second window. One process serves the app, so a set is enough.
const running = new Set();

// Returns a function that ends the action, or null when the same one is already running.
export function begin(key) {
  if (running.has(key)) return null;
  running.add(key);
  return () => running.delete(key);
}
