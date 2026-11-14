class PendingSync {
  constructor(storage) { this.storage = storage; this.running = false; }
  entries(accountId) {
    if (!this.storage) throw new Error('Device storage is unavailable. Enable storage to cache entries safely.');
    const entries = new Map();
    for (let index = 0; index < this.storage.length; index++) {
      const storageKey = this.storage.key(index);
      if (!storageKey?.startsWith('tong:pending:')) continue;
      const value = JSON.parse(this.storage.getItem(storageKey));
      if (!value?.key || !value.body) continue;
      const [, , userId, ...parts] = storageKey.split(':');
      if (accountId !== undefined && accountId !== userId) continue;
      const task = parts.join(':');
      const path = value.path || (task === 'inventory-management' ? '/api/inventory/manage' : null);
      if (!path) continue;
      const entry = entries.get(value.key) || { ...value, path, userId, task, storageKeys: [] };
      entry.storageKeys.push(storageKey);
      entries.set(value.key, entry);
    }
    return [...entries.values()].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }
  async sync(send, settled, accountId) {
    if (this.running) return;
    this.running = true;
    try {
      for (const entry of this.entries(accountId)) {
        if (entry.blocked) break;
        let result;
        try { result = await send(entry); } catch (error) {
          if (!error.uncertain) {
            for (const key of entry.storageKeys) {
              const value = JSON.parse(this.storage.getItem(key));
              if (value?.key === entry.key) this.storage.setItem(key, JSON.stringify({ ...value, blocked: true, error: error.message }));
            }
          }
          break;
        }
        await settled(entry, result);
        for (const key of entry.storageKeys) {
          const value = JSON.parse(this.storage.getItem(key));
          if (value?.key === entry.key) this.storage.removeItem(key);
        }
      }
    } finally { this.running = false; }
  }
}
if (typeof module !== 'undefined') module.exports = { PendingSync };
