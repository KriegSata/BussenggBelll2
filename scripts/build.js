const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const publicDir = path.join(root, "public");
const distDir = path.join(root, "dist");

fs.rmSync(distDir, { recursive: true, force: true });
fs.cpSync(publicDir, distDir, { recursive: true });
const vendorDir = path.join(distDir, 'vendor');
fs.mkdirSync(vendorDir, { recursive: true });
for (const [source, target] of [
  ['echarts/dist/echarts.min.js', 'echarts.min.js'],
  ['echarts/LICENSE', 'echarts-LICENSE'],
  ['echarts/NOTICE', 'echarts-NOTICE']
]) fs.copyFileSync(path.join(root, 'node_modules', source), path.join(vendorDir, target));
console.log(`Copied PWA assets to ${path.relative(root, distDir)}`);
