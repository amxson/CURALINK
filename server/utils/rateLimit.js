// Small in-memory limiter, enough for a single server instance.
module.exports = function rateLimit({ windowMs, max }) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    if (hits.size > 10000) for (const [key, entry] of hits) if (entry.reset <= now) hits.delete(key);
    let entry = hits.get(req.ip);
    if (!entry || entry.reset <= now) hits.set(req.ip, (entry = { count: 0, reset: now + windowMs }));
    if (++entry.count > max) return res.status(429).send("Too many requests. Please try again later.");
    next();
  };
};
