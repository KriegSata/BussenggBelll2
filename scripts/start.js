const { spawn } = require('node:child_process');
const path = require('node:path');
const { configuration, prepare, capture } = require('./snapshot');

(async () => {
  const config = configuration();
  const restored = await prepare(config);
  if (restored) console.log('Loaded the updated shared development snapshot.');
  // A source's first startup captures its existing database without replacing it.
  if (config.mode === 'source' && !require('node:fs').existsSync(config.shared)) await capture(config);
  const child = spawn(process.execPath, [...(process.argv.includes('--watch') ? ['--watch'] : []), path.join(__dirname, '../src/server.js')], {
    stdio: 'inherit', windowsHide: true,
    env: { ...process.env, TONG_SNAPSHOT_ACTIVE: config.mode === 'off' ? '0' : '1', ...(config.mode === 'off' ? {} : { TONG_SKIP_SEED: '1' }) }
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
  child.on('error', error => { console.error(error.message); process.exitCode = 1; });
  child.on('exit', code => { process.exitCode = code || 0; });
})().catch(error => { console.error(error.message); process.exitCode = 1; });
