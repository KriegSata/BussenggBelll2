// Downloaded data is disposable; account drafts and queued uploads are retained.
function clearDownloadedData(local, session, memory) {
  const downloaded = key => key.startsWith('tong:api-cache:') || key.startsWith('tong:reports:') || key.startsWith('tong:last-undo:');
  for (const storage of [local, session]) {
    if (!storage) continue;
    try {
      const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
      for (const key of keys) if (key && downloaded(key)) storage.removeItem(key);
    } catch { /* Unavailable storage must not prevent signing out. */ }
  }
  if (memory) for (const key of memory.keys()) if (downloaded(`tong:${key}`)) memory.delete(key);
}
if (typeof module !== 'undefined') module.exports = { clearDownloadedData };
