const fs = require('node:fs');
const path = require('node:path');

function tool(name, env) {
  if (env.PG_BIN) return path.join(env.PG_BIN, process.platform === 'win32' ? name + '.exe' : name);
  if (process.platform === 'win32') {
    const directory = path.join(env.ProgramFiles || 'C:\\Program Files', 'PostgreSQL');
    if (fs.existsSync(directory)) {
      for (const version of fs.readdirSync(directory).sort((a, b) => Number(b) - Number(a))) {
        const executable = path.join(directory, version, 'bin', name + '.exe');
        if (fs.existsSync(executable)) return executable;
      }
    }
  }
  return name;
}

module.exports = { tool };
