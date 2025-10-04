export default function errorMiddleware(err, _req, res, _next){
  const status = err.status || 500;
  const message = err.message || 'Server error';
  // dump stack to console for debugging
  if (process.env.NODE_ENV !== 'test') {
    console.error('[API ERROR]', message);
    if (err.stack) console.error(err.stack);
  }
  res.status(status).json({ ok: false, error: message });
}
