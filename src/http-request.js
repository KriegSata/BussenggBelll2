// Read bodies before reserving database connections or acquiring write locks.
function parseJson(req, { timeoutMs = 10000, maxBytes = 2000000 } = {}) {
  if (req.parsedBody !== undefined) return Promise.resolve(req.parsedBody);
  return new Promise((resolve, reject) => {
    let bytes = 0;
    const chunks = [];
    const fail = (message, status) => finish(Object.assign(new Error(message), { status }));
    const timer = setTimeout(() => fail('Request body timed out.', 408), timeoutMs);
    function finish(error, value) {
      clearTimeout(timer);
      req.removeListener('data', data);
      req.removeListener('end', end);
      req.removeListener('error', errorHandler);
      req.removeListener('aborted', aborted);
      if (error) { req.resume(); reject(error); } else { req.parsedBody = value; resolve(value); }
    }
    function data(chunk) {
      bytes += chunk.length;
      if (bytes > maxBytes) return fail('Request body is too large.', 413);
      chunks.push(Buffer.from(chunk));
    }
    function end() {
      let value;
      try { value = bytes ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; }
      catch { return fail('Request body must be valid JSON.', 400); }
      if (!value || Array.isArray(value) || typeof value !== 'object') return fail('Request body must be a JSON object.', 400);
      finish(null, value);
    }
    function errorHandler() { fail('Request body interrupted.', 400); }
    function aborted() { fail('Request body interrupted.', 400); }
    req.on('data', data);
    req.on('end', end);
    req.on('error', errorHandler);
    req.on('aborted', aborted);
    if (Number(req.headers['content-length']) > maxBytes) fail('Request body is too large.', 413);
  });
}
async function dispatch(req, res, { ready, db, route, json, bodyOptions }) {
  try {
    if (req.method === 'POST') await parseJson(req, bodyOptions);
    await ready;
    const pathname = new URL(req.url, 'http://localhost').pathname;
    // Auth uses atomic statements, not the operational write lock.
    const write = req.method === 'POST' && !['/api/login', '/api/logout'].includes(pathname);
    await db.withSession(write, () => route(req, res));
  } catch (error) {
    if (res.destroyed || res.writableEnded) return;
    if (error.status) {
      res.setHeader('Connection', 'close');
      res.once('finish', () => req.destroy());
    } else console.error(error);
    await json(res, error.status || 500, { error: error.status ? error.message : 'Unexpected server error.' });
  }
}
module.exports = { parseJson, dispatch };
