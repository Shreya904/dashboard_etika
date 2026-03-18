type Bucket = {
  count: number;
  resetAt: number;
};

const windowMs = Number(process.env.CONTACT_RATE_LIMIT_WINDOW_MS || 60000);
const maxRequests = Number(process.env.CONTACT_RATE_LIMIT_MAX || 5);

const store = new Map<string, Bucket>();

export const checkRateLimit = (key: string): boolean => {
  const now = Date.now();
  const current = store.get(key);

  if (!current || current.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }

  if (current.count >= maxRequests) {
    return false;
  }

  current.count += 1;
  store.set(key, current);
  return true;
};
