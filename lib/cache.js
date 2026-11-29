// In-memory TTL cache with stale-while-revalidate and in-flight de-duplication.
// Nothing is ever written to disk: restart the process and the cache is gone.

export class Cache {
  constructor({ ttlMs, staleMs = 0, maxEntries = 500 }) {
    this.ttlMs = ttlMs;
    this.staleMs = staleMs;
    this.maxEntries = maxEntries;
    this.entries = new Map(); // key -> { value, freshUntil, staleUntil }
    this.inflight = new Map(); // key -> Promise
  }

  /**
   * Return a cached value, or load it. A stale value is returned immediately
   * while a refresh runs in the background.
   * @returns {Promise<{ value: any, hit: 'fresh' | 'stale' | 'miss' }>}
   */
  async get(key, loader) {
    const now = Date.now();
    const entry = this.entries.get(key);

    if (entry && now < entry.freshUntil) {
      this.#touch(key, entry);
      return { value: entry.value, hit: 'fresh' };
    }
    if (entry && now < entry.staleUntil) {
      this.#touch(key, entry);
      this.#load(key, loader).catch(() => {}); // keep serving stale on failure
      return { value: entry.value, hit: 'stale' };
    }
    return { value: await this.#load(key, loader), hit: 'miss' };
  }

  #load(key, loader) {
    if (this.inflight.has(key)) return this.inflight.get(key);
    const p = (async () => {
      try {
        const value = await loader();
        const now = Date.now();
        this.#set(key, {
          value,
          freshUntil: now + this.ttlMs,
          staleUntil: now + this.ttlMs + this.staleMs,
        });
        return value;
      } finally {
        this.inflight.delete(key);
      }
    })();
    this.inflight.set(key, p);
    return p;
  }

  #touch(key, entry) {
    // Map preserves insertion order; re-inserting marks it most recently used.
    this.entries.delete(key);
    this.entries.set(key, entry);
  }

  #set(key, entry) {
    this.entries.delete(key);
    this.entries.set(key, entry);
    while (this.entries.size > this.maxEntries) {
      this.entries.delete(this.entries.keys().next().value);
    }
  }
}
