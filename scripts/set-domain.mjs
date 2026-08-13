/**
 * Rewrite the production domain across the whole project.
 *
 * The canonical URLs, Open Graph tags, sitemap, robots.txt and the .ics UID all
 * have to agree with the domain the site is actually served from, or the SEO
 * pass fails and calendar clients treat re-imports as new events.
 *
 * Usage:
 *   npm run set-domain -- my-site.netlify.app
 *   npm run set-domain -- my-site.netlify.app --dry
 */

import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const CURRENT = 'gather-wdd330.netlify.app';
const EXTENSIONS = new Set(['.html', '.xml', '.txt', '.js', '.json', '.md', '.webmanifest']);
const SKIP_DIRS = new Set(['node_modules', '.git', '.netlify', 'scripts']);

const args = process.argv.slice(2);
const dry = args.includes('--dry');
const target = args.find((a) => !a.startsWith('--'));

if (!target) {
  console.error('Usage: npm run set-domain -- <your-domain>   (e.g. gather-abc123.netlify.app)');
  process.exit(1);
}

// Accept a full URL or a bare host, and normalise to a bare host.
const domain = target
  .replace(/^https?:\/\//, '')
  .replace(/\/+$/, '')
  .trim();

if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) {
  console.error(`"${domain}" does not look like a domain.`);
  process.exit(1);
}

if (domain === CURRENT) {
  console.log(`Already set to ${domain}. Nothing to do.`);
  process.exit(0);
}

/** @param {string} dir @param {string[]} acc */
function walk(dir, acc = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, acc);
    else if (EXTENSIONS.has(extname(entry))) acc.push(full);
  }
  return acc;
}

let filesChanged = 0;
let occurrences = 0;

for (const file of walk('.')) {
  const before = readFileSync(file, 'utf8');
  if (!before.includes(CURRENT)) continue;

  const count = before.split(CURRENT).length - 1;
  const after = before.split(CURRENT).join(domain);

  if (!dry) writeFileSync(file, after);
  filesChanged += 1;
  occurrences += count;
  console.log(`  ${dry ? '[dry] ' : ''}${file.replace(/^\.\//, '')} — ${count}`);
}

console.log(
  `\n${dry ? 'Would update' : 'Updated'} ${occurrences} occurrence(s) across ${filesChanged} file(s): ${CURRENT} -> ${domain}`
);

if (!dry && filesChanged > 0) {
  console.log(
    '\nRemember to update CURRENT in scripts/set-domain.mjs if you need to run this again.'
  );
}
