// check-porter.mjs — Compare src/lib/porter.ts with SQLite FTS5's porter stemmer.
// Usage: node --experimental-strip-types scripts/rebuild/check-porter.mjs words.tsv
// words.tsv: one "word<TAB>sqlite_stem" per line (made by the Python helper in the rebuild notes).
import { readFileSync } from 'node:fs';
import { stem } from '../../src/lib/porter.ts';

const lines = readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean);
let bad = 0;
const examples = [];
for (const line of lines) {
  const [word, expected] = line.split('\t');
  const got = stem(word);
  if (got !== expected) {
    bad++;
    if (examples.length < 25) examples.push(`${word}: sqlite=${expected} ours=${got}`);
  }
}
console.log(`${lines.length} words, ${bad} mismatches (${((bad / lines.length) * 100).toFixed(3)}%)`);
for (const e of examples) console.log('  ' + e);
