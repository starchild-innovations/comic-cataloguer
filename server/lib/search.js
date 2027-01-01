// Turns a search box entry into a MongoDB filter.
//
// Words go to MongoDB text search as typed (whole words, any of them, and
// "exact phrases"). Text search alone can't find part of a word or an issue
// number, so on top of it:
//   - words also match the start of a word in the title, series, characters or
//     tags, when every typed word does ("bat ye" finds "Batman: Year One")
//   - a number has to match: the issue number, a number in the title, series,
//     characters or tags, or the year on the cover ("batman 423", "x-men 2099")
//   - a word or number after a dash leaves out the comics it matches
const FIELDS = ['title', 'series', 'primaryCharacters'].map(f => `enriched.${f}`).concat('tags');
const STOP = new Set(['a', 'an', 'and', 'at', 'by', 'for', 'from', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);
const NUMBER_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const NUMBER = /^#?(\d[\p{L}\p{N}]*(?:[./]\d+)?)$/u;
const START = '(?<![\\p{L}\\p{N}])';
const END = '(?![\\p{L}\\p{N}])';

//   'spider -venom' -> { words: ['spider'], phrases: [], numbers: [], exclude: ['venom'] }
//   'batman #423'   -> { words: ['batman'], phrases: [], numbers: [{ value: '423', after: 'batman' }], exclude: [] }
export function parseSearch(q) {
  const out = { words: [], phrases: [], numbers: [], exclude: [] };
  const tokens = String(q ?? '').replace(/\0/g, '').match(/-?"[^"]*"?|\S+/g) || [];
  let previous = null;
  for (const token of tokens) {
    const excluded = token.startsWith('-');
    const term = excluded ? token.slice(1) : token;
    if (!term.replace(/"/g, '').trim()) continue;
    const number = NUMBER.exec(term)?.[1];
    if (excluded) out.exclude.push(term);
    else if (term.startsWith('"')) out.phrases.push(term);
    else if (number) {
      // "batman issue 423": the word only introduces the number.
      if (previous && /^(issue|number|no\.?)$/i.test(previous)) out.words.pop();
      out.numbers.push({ value: number, after: previous });
    } else out.words.push(term);
    previous = excluded || number || term.startsWith('"') ? null : term;
  }
  return out;
}

// `findText(search)` returns the ids that MongoDB text search finds.
// Returns the conditions a comic must all meet.
export async function searchConditions(q, findText) {
  const { words, phrases, numbers, exclude } = parseSearch(q);
  const all = [];

  if (phrases.length) {
    const exact = { _id: { $in: await findText([...phrases, ...words].join(' ')) } };
    // "batman 423" in quotes: the title and the issue number are separate fields, so the
    // phrase also means Batman with issue number 423.
    const issue = phrases.length === 1 && !words.length && /^"\s*(.+?)\s+#?(\d[^\s"]*)\s*"?$/.exec(phrases[0]);
    if (issue && NUMBER.test(issue[2])) {
      const named = { _id: { $in: await findText(`"${issue[1]}"`) } };
      all.push({ $or: [exact, { $and: [named, issueIs(issue[2])] }] });
    } else all.push(exact);
  } else if (words.length) {
    const any = [{ _id: { $in: await findText(words.join(' ')) } }];
    const typed = words.filter(w => /[\p{L}\p{N}]/u.test(w));
    const main = typed.filter(w => !STOP.has(w.toLowerCase()));
    const starts = main.length ? main : typed;
    if (starts.length) any.push({ $and: starts.map(w => inFields(START + escapeRegex(w))) });
    all.push({ $or: any });
  }
  for (const n of numbers) all.push(numberCondition(n));

  for (const term of exclude) {
    // MongoDB splits "spider-man" into "spider" and "man", which would leave out
    // Iron Man too, so a word with anything inside it is looked up as a phrase.
    const whole = !term.startsWith('"') && /[\p{L}\p{N}][^\p{L}\p{N}]+[\p{L}\p{N}]/u.test(term);
    all.push({ _id: { $nin: await findText(whole ? `"${term.replace(/"/g, '')}"` : term) } });
    const number = NUMBER.exec(term)?.[1];
    if (number) all.push({ $nor: [numberCondition({ value: number })] });
  }
  return all;
}

// "423" is issue 423, #423, 0423 or 423A, but not 1423, 4230 or 423.1.
function issueIs(value) {
  const digits = escapeRegex(value.replace(/^0+(?=\d)/, ''));
  return matches('enriched.issueNumber', `^[^\\p{N}]*0*${digits}(?![\\p{N}]|[./]\\p{N})`);
}

function numberCondition({ value, after }) {
  const any = [
    issueIs(value),
    ...inFields(START + escapeRegex(value) + END).$or
  ];
  if (/^\d{4}$/.test(value)) any.push(matches('enriched.coverDate', START + value + END));
  // "fantastic 4" is also "Fantastic Four".
  const word = NUMBER_WORDS[Number(value)];
  if (word && after) any.push(...inFields(`${START}${escapeRegex(after)}\\s+${word}${END}`).$or);
  return { $or: any };
}

function matches(field, pattern) {
  return { [field]: { $regex: pattern, $options: 'i' } };
}

function inFields(pattern) {
  return { $or: FIELDS.map(f => matches(f, pattern)) };
}

export function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
