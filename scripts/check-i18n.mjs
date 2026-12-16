import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function parseDict(filePath) {
  const src = fs.readFileSync(filePath, 'utf8');
  const map = new Map();
  // Match 'key': 'value' or 'key':\n    'value'
  const re = /'([a-zA-Z0-9._-]+)'\s*:\s*\n?\s*'((?:\\'|[^'])*)'/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    map.set(m[1], m[2]);
  }
  return map;
}

function placeholders(str) {
  return [...str.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort();
}

const root = path.resolve(import.meta.dirname, '../src/i18n');
const enMap = parseDict(path.join(root, 'en.ts'));
const zhMap = parseDict(path.join(root, 'zh-CN.ts'));

assert.ok(enMap.size >= 80, `Expected >= 80 i18n keys, got ${enMap.size}`);

const missingInZh = [...enMap.keys()].filter((k) => !zhMap.has(k));
const extraInZh = [...zhMap.keys()].filter((k) => !enMap.has(k));
assert.deepEqual(missingInZh, [], `Missing keys in zh-CN.ts: ${missingInZh.join(', ')}`);
assert.deepEqual(extraInZh, [], `Extra keys in zh-CN.ts: ${extraInZh.join(', ')}`);

for (const [k, enVal] of enMap.entries()) {
  const zhVal = zhMap.get(k);
  assert.ok(enVal.trim().length > 0, `Empty en value for ${k}`);
  assert.ok(zhVal.trim().length > 0, `Empty zh-CN value for ${k}`);
  assert.deepEqual(
    placeholders(enVal),
    placeholders(zhVal),
    `Placeholder mismatch for ${k}: en=${placeholders(enVal)} zh=${placeholders(zhVal)}`
  );
}

console.log(`PASS: i18n parity verified (${enMap.size} keys matched 1:1 between en and zh-CN with identical placeholders).`);
