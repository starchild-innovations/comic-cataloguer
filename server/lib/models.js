// The model used for covers, prices and listings when .env names none.
export const DEFAULT_MODEL = 'gpt-6-luna';

// Models a .env may name that OpenAI has shut down or is about to, with the date from
// https://developers.openai.com/api/docs/deprecations (read 26 December 2026). Versions
// up to v0.1.19 put gpt-4o and gpt-4o-mini in .env.example, so many copies name them.
const SHUTDOWN = new Map(Object.entries({
  'gpt-4o': '2027-01-14',
  'gpt-4o-mini': '2027-01-14',
  'gpt-4.1': '2027-01-14',
  'gpt-4.1-mini': '2027-01-14',
  'gpt-4o-2024-05-13': '2026-10-23',
  'gpt-4.1-nano': '2026-10-23',
  'o4-mini': '2026-10-23',
  'o3': '2026-12-11',
  'gpt-5': '2026-12-11',
  'gpt-5-mini': '2026-12-11',
  'gpt-5-nano': '2026-12-11'
}));

// When OpenAI shuts a model down, as a Date, or null if it is not on the list. A dated
// version ("gpt-4o-2024-08-06") goes with the model it belongs to.
export function shutdownDate(model) {
  const id = String(model || '').trim();
  const day = SHUTDOWN.get(id) || SHUTDOWN.get(id.replace(/-\d{4}-\d{2}-\d{2}$/, ''));
  return day ? new Date(`${day}T00:00:00Z`) : null;
}

// One plain line for each model setting that names such a model. The setting itself is
// left as it is: which model to pay for is the user's choice.
export function retiredModelWarnings(env = process.env, now = new Date()) {
  const settings = [
    ['OPENAI_MODEL_VISION', "covers can't be read"],
    ['OPENAI_MODEL_TEXT', "prices and listings can't be made"]
  ];
  return settings.flatMap(([name, effect]) => {
    const model = String(env[name] || '').trim();
    const date = shutdownDate(model);
    if (!date) return [];
    const day = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    const what = now >= date
      ? `a model OpenAI shut down on ${day}, so ${effect} with it`
      : `a model OpenAI shuts down on ${day}. From then on ${effect} with it`;
    return [`[models] ${name} is set to ${model}, ${what}. In .env, change it to ${DEFAULT_MODEL}, or delete the line to use the app's default model.`];
  });
}
