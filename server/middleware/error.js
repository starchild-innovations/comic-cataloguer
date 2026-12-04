// Plain words for errors from OpenAI's API (the SDK's APIError carries a
// numeric status plus the raw error body and response headers).
export function describeOpenAIError(err) {
  if (!err || typeof err.status !== 'number' || !(err.error || err.headers)) return null;
  const code = String(err.code || err.error?.code || err.error?.type || '');
  if (err.status === 401) return 'OpenAI rejected the API key. Check OPENAI_API_KEY in .env.';
  if (code === 'insufficient_quota') return 'Your OpenAI account has no credit left. Add credit at platform.openai.com, then try again.';
  if (err.status === 404 || code === 'model_not_found') {
    return 'OpenAI does not recognise the model. Check OPENAI_MODEL_VISION and OPENAI_MODEL_TEXT in .env.';
  }
  if (err.status === 429) return 'OpenAI is rate-limiting requests. Wait a moment and try again.';
  if (err.status === 403) return 'OpenAI refused the request for this API key (403). Check the key\'s project and model access.';
  if (err.status >= 500) return 'OpenAI is having problems right now. Try again shortly.';
  return `OpenAI rejected the request (${err.status}).`;
}

export default function errorMiddleware(err, _req, res, _next){
  // A malformed comic id (for example in an export) is a bad request, not a crash.
  if (err && err.name === 'CastError') {
    return res.status(400).json({ ok: false, error: 'That comic id is not valid.' });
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
