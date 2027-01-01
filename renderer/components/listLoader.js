// Loads the collection list. The newest request always wins: a search, filter or sort
// made while an older list is still loading replaces it, and the older reply is dropped.
export function createListLoader({ fetchPage, onStart, onResult, onError }) {
  let newest = 0;        // number of the latest request
  let busy = false;
  let page = 1;
  let hasMore = true;

  async function run(append) {
    const mine = ++newest;
    const wanted = append ? page + 1 : 1;
    busy = true;
    if (!append) {
      hasMore = true;
      onStart && onStart();
    }
    let res;
    try { res = await fetchPage(wanted); }
    catch (error) { res = { ok: false, error }; }
    if (mine !== newest) return;
    busy = false;
    if (!res || !res.ok) {
      onError && onError({ append, error: res && typeof res.error === 'string' ? res.error : '' });
      return;
    }
    page = wanted;
    hasMore = !!res.hasMore;
    onResult(res.data, { append });
  }

  return {
    // Start the list again with the current search, filters and sort.
    reload: () => run(false),
    // The next page, unless something is loading already or there is no more.
    more: async () => { if (!busy && hasMore) await run(true); },
  };
}
