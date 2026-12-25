import { APIConnectionError, APIConnectionTimeoutError } from 'openai';

// Plain words for errors from OpenAI's API (the SDK's APIError carries a
// numeric status plus the raw error body and response headers).
export function describeOpenAIError(err) {
  // No answer at all: the SDK's timeout and connection errors carry no status.
  if (err instanceof APIConnectionTimeoutError) return 'OpenAI did not answer in time. Try again in a moment.';
  if (err instanceof APIConnectionError) return 'Could not reach OpenAI. Check your internet connection, then try again.';
  if (!err || typeof err.status !== 'number' || !(err.error || err.headers)) return null;
  const code = String(err.code || err.error?.code || err.error?.type || '');
  if (err.status === 401) return 'OpenAI rejected the API key. Check OPENAI_API_KEY in .env, then restart the app.';
  if (code === 'insufficient_quota') return 'Your OpenAI account has no credit left. Add credit at platform.openai.com, then try again.';
  if (err.status === 404 || code === 'model_not_found') {
    return 'OpenAI does not recognise the model. Check OPENAI_MODEL_VISION and OPENAI_MODEL_TEXT in .env.';
  }
  if (err.status === 429) return 'OpenAI is rate-limiting requests. Wait a moment and try again.';
  if (err.status === 403) return 'OpenAI refused the request for this API key (403). Check the key\'s project and model access.';
  if (err.status >= 500) return 'OpenAI is having problems right now. Try again shortly.';
  // OpenAI's own words say which setting or model it objects to.
  const said = String(err.error?.message || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  return `OpenAI rejected the request (${err.status})${said ? `: ${said}` : '.'}`;
}

// The database stopped answering (MongoDB was stopped, or the connection dropped).
export const DB_UNREACHABLE = "Can't reach MongoDB. Start MongoDB (or check MONGODB_URI in .env), then try again.";
export function isDatabaseUnreachable(err) {
  if (!err) return false;
  const name = String(err.name || '');
  if (/^Mongo(ServerSelection|Network|NetworkTimeout|NotConnected|TopologyClosed)Error$/.test(name)) return true;
  // Mongoose queues a query while disconnected, then gives up with this message.
  return name === 'MongooseError' && /buffering timed out/i.test(String(err.message || ''));
}

// An /api path no route answered: a JSON 404, not the app's page.
export function apiNotFound(_req, res) {
  res.status(404).json({ ok: false, error: 'No such API endpoint.' });
}

// A saved value of the wrong kind (a status that does not exist, a rating that is not
// a number): one plain line per field, not Mongoose's own wording.
export function describeValidationError(err) {
  if (!err || err.name !== 'ValidationError' || !err.errors) return null;
  const lines = Object.entries(err.errors).map(([path, e]) => {
    // An item in a list ("tags.0") is reported for the list.
    const field = path.replace(/\.\d+$/, '');
    if (field !== path) return `${field} must be a list of words.`;
    if (e?.kind === 'enum' && Array.isArray(e?.properties?.enumValues)) {
      return `${field} must be one of: ${e.properties.enumValues.join(', ')}.`;
    }
    if (e?.name === 'CastError' && e?.kind) {
      const kind = String(e.kind).toLowerCase();
      if (kind === 'number') return `${field} must be a number.`;
      if (kind === 'date') return `${field} must be a date.`;
      if (kind === 'boolean') return `${field} must be true or false.`;
      if (kind.startsWith('[')) return `${field} must be a list.`;
      return `${field} has the wrong kind of value.`;
    }
    return `${field} is not valid.`;
  });
  return `Not saved: ${lines.join(' ')}`;
}

export default function errorMiddleware(err, _req, res, _next){
  const invalid = describeValidationError(err);
  if (invalid) return res.status(400).json({ ok: false, error: invalid });
  // A malformed comic id (for example in an export) is a bad request, not a crash.
  if (err && err.name === 'CastError') {
    return res.status(400).json({ ok: false, error: 'That comic id is not valid.' });
  }
  if (isDatabaseUnreachable(err)) {
    if (process.env.NODE_ENV !== 'test') console.error('[API ERROR] database unreachable:', err.message);
    return res.status(503).json({ ok: false, error: DB_UNREACHABLE });
  }
  const friendly = describeOpenAIError(err);
  // An OpenAI problem is not this server's status code: report it as a bad gateway.
  const status = friendly ? 502 : (err.status || 500);
  const message = friendly || err.message || 'Server error';
  // dump stack to console for debugging
  if (process.env.NODE_ENV !== 'test') {
    console.error('[API ERROR]', err.message || message);
    if (err.stack) console.error(err.stack);
  }
  res.status(status).json({ ok: false, error: message });
}
