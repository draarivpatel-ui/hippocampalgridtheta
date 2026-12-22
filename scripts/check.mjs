import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const failures = [];
const passes = [];

function pass(message) {
  passes.push(message);
}

function fail(message) {
  failures.push(message);
}

function requireCondition(condition, message) {
  if (condition) pass(message);
  else fail(message);
}

function walk(directory) {
  const output = [];
  for (const entry of readdirSync(directory)) {
    if (entry === 'node_modules' || entry === '.git' || entry === '.DS_Store') continue;
    const full = join(directory, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) output.push(...walk(full));
    else output.push(full);
  }
  return output;
}

const files = walk(root).sort();
const relativeFiles = files.map((file) => relative(root, file));
const textExtensions = new Set(['.js', '.mjs', '.html', '.css', '.json', '.webmanifest', '.md']);
function extensionOf(file) {
  const match = /\.[^.\\/]+$/.exec(file);
  return match ? match[0] : '';
}
const textFiles = files.filter((file) => textExtensions.has(extensionOf(file)));

const requiredFiles = [
  'package.json',
  'index.html',
  'styles.css',
  'manifest.webmanifest',
  'sw.js',
  'src/app.js',
  'src/hippocampalgridtheta_engine.js',
  'tests/hippocampalgridtheta.test.mjs',
  'assets/icon-192.png',
  'assets/icon-512.png'
];
for (const file of requiredFiles) {
  requireCondition(relativeFiles.includes(file), 'required file present: ' + file);
}

const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
for (const key of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
  requireCondition(!packageJson[key] || Object.keys(packageJson[key]).length === 0, 'zero dependency field: ' + key);
}
requireCondition(packageJson.scripts && packageJson.scripts.check === 'node scripts/check.mjs', 'check script configured');
requireCondition(packageJson.scripts && packageJson.scripts.test === 'node --test tests/hippocampalgridtheta.test.mjs', 'test script configured');
requireCondition(!existsSync(join(root, 'node_modules')), 'node_modules absent');

for (const file of files.filter((item) => item.endsWith('.js') || item.endsWith('.mjs'))) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    pass('syntax valid: ' + relative(root, file));
  } catch (error) {
    fail('syntax invalid: ' + relative(root, file) + ' - ' + error.message);
  }
}

const urlPattern = /https?:\/\//;
const unicodeDashPattern = new RegExp('[\\u2013\\u2014]');
for (const file of textFiles) {
  const content = readFileSync(file, 'utf8');
  if (extensionOf(file) !== '.md') {
    requireCondition(!urlPattern.test(content), 'zero network URL literals: ' + relative(root, file));
  }
  requireCondition(!unicodeDashPattern.test(content), 'zero Unicode en or em dashes: ' + relative(root, file));
}

const manifest = JSON.parse(readFileSync(join(root, 'manifest.webmanifest'), 'utf8'));
requireCondition(manifest.display === 'standalone', 'manifest standalone display configured');
requireCondition(Array.isArray(manifest.icons) && manifest.icons.length === 2, 'manifest has two local icons');
for (const size of [192, 512]) {
  const iconPath = join(root, 'assets', 'icon-' + size + '.png');
  if (!existsSync(iconPath)) {
    fail('PNG icon exists: ' + size);
    continue;
  }
  const bytes = readFileSync(iconPath);
  const signature = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  requireCondition(signature, 'PNG signature valid: ' + size);
  requireCondition(bytes.readUInt32BE(16) === size && bytes.readUInt32BE(20) === size, 'PNG dimensions exact: ' + size);
}

const indexHtml = readFileSync(join(root, 'index.html'), 'utf8');
const stylesCss = readFileSync(join(root, 'styles.css'), 'utf8');
for (const id of ['arenaCanvas', 'autocorrCanvas', 'phaseCanvas', 'presetSelect', 'playbackInput', 'themeToggle', 'landmarkResetInput']) {
  requireCondition(indexHtml.includes('id="' + id + '"'), 'required UI control present: ' + id);
}
requireCondition(indexHtml.includes('src/hippocampalgridtheta_engine.js') && indexHtml.includes('src/app.js'), 'local scripts wired in index');
requireCondition(indexHtml.includes('manifest.webmanifest') && indexHtml.includes('assets/icon-192.png'), 'manifest and icon wired in index');
requireCondition(!/(eyebrow|kicker|subtitle|tagline)/i.test(indexHtml + '\n' + stylesCss), 'no eyebrow, kicker, subtitle, or tagline helper markup');
requireCondition(!/<h1[^>]*>[^<]*<\/h1>\s*<(?:p|div|span)/i.test(indexHtml), 'no helper line directly under main title');
requireCondition(/@media print/.test(stylesCss), 'print brief styles present');
requireCondition(/@media \(max-width: 680px\)/.test(stylesCss), 'responsive mobile styles present');

const swSource = readFileSync(join(root, 'sw.js'), 'utf8');
for (const asset of ['./index.html', './styles.css', './src/app.js', './src/hippocampalgridtheta_engine.js', './assets/icon-192.png', './assets/icon-512.png']) {
  requireCondition(swSource.includes("'" + asset + "'"), 'service worker caches ' + asset);
}

for (const message of passes) console.log('PASS ' + message);
for (const message of failures) console.error('FAIL ' + message);
console.log('HYGIENE_CHECKS_PASSED ' + passes.length);
if (failures.length > 0) {
  console.error('HYGIENE_CHECKS_FAILED ' + failures.length);
  process.exit(1);
}
