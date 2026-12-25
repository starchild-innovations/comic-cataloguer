// Actions that are running now, by name and comic. Each AI action costs money, so a
// double click or a held key must not start the same one twice. No page access, so
// the tests can load it.
const running = new Map();
const keyOf = (action, id) => `${action}:${id}`;

export const isRunning = (action, id) => running.has(keyOf(action, id));

// Starts the action, or hands back the one already running for this comic.
export function share(action, id, start) {
  const key = keyOf(action, id);
  if (running.has(key)) return running.get(key);
  const run = (async () => start())().finally(() => running.delete(key));
  running.set(key, run);
  return run;
}
