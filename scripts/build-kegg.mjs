#!/usr/bin/env node
// Builds public/data/kegg.json: gene -> KEGG pathways, orthology and EC
// numbers, plus the gene boxes on every pathway map so the gene page can draw
// the map with the gene highlighted and its neighbours clickable.
//
// Runs in the Pages workflow (needs network). The output is not committed.
//
// Usage:
//   node --experimental-strip-types scripts/build-kegg.mjs [--soft] [--max-age-days N]
//
//   --soft            exit 0 when KEGG cannot be reached (keeps any existing file)
//   --max-age-days N  skip the rebuild when the existing file is younger than N days

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildKeggIndex, isOverviewMap, parseTsvPairs, pathwayNumber } from '../src/lib/keggParse.ts';

const here = dirname(fileURLToPath(import.meta.url));
const GENES = resolve(here, '../public/data/genes.json');
const OUT = resolve(here, '../public/data/kegg.json');
const REST = 'https://rest.kegg.jp';
const ORG = 'mtu';
// KEGG asks REST clients to keep to a few requests per second.
const DELAY_MS = 400;

const args = process.argv.slice(2);
const soft = args.includes('--soft');
const maxAgeIdx = args.indexOf('--max-age-days');
const maxAgeDays = maxAgeIdx >= 0 ? Number(args[maxAgeIdx + 1]) : null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function existingAgeDays() {
  if (!existsSync(OUT)) return null;
  try {
    const built = Date.parse(JSON.parse(readFileSync(OUT, 'utf8')).builtAt);
    return Number.isFinite(built) ? (Date.now() - built) / 86_400_000 : null;
  } catch {
    return null;
  }
}

async function get(path, { optional = false } = {}) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await sleep(1500 * attempt);
    try {
      const res = await fetch(`${REST}/${path}`, {
        headers: { 'User-Agent': 'MtbScope pathway index', Accept: 'text/plain' },
        signal: AbortSignal.timeout(60_000),
      });
      if (res.status === 404 && optional) return '';
      if (!res.ok) throw new Error(`${path} HTTP ${res.status}`);
      const text = await res.text();
      await sleep(DELAY_MS);
      return text;
    } catch (error) {
      lastError = error;
    }
  }
  if (optional) {
    console.warn(`KEGG: skipped ${path} (${lastError instanceof Error ? lastError.message : lastError})`);
    return '';
  }
  throw lastError;
}

async function main() {
  const age = existingAgeDays();
  if (maxAgeDays !== null && age !== null && age < maxAgeDays) {
    console.log(`KEGG index is ${age.toFixed(1)} days old (limit ${maxAgeDays}); keeping it.`);
    return;
  }

  const catalog = JSON.parse(readFileSync(GENES, 'utf8'));
  const orfs = new Set(catalog.genes.map((g) => g.o));

  const pathwayList = await get(`list/pathway/${ORG}`);
  const pathwayLinks = await get(`link/pathway/${ORG}`);
  const koLinks = await get(`link/ko/${ORG}`, { optional: true });
  const ecLinks = await get(`link/enzyme/${ORG}`, { optional: true });
  const koList = await get('list/ko', { optional: true });

  const numbers = [...new Set(parseTsvPairs(pathwayList).map(([id]) => pathwayNumber(id)).filter(Boolean))];
  const kgml = new Map();
  let failed = 0;
  for (const n of numbers) {
    if (isOverviewMap(n)) continue;
    const xml = await get(`get/${ORG}${n}/kgml`, { optional: true });
    if (xml) kgml.set(n, xml);
    else failed++;
  }

  const index = buildKeggIndex({
    org: ORG,
    builtAt: new Date().toISOString(),
    pathwayList,
    pathwayLinks,
    koLinks,
    ecLinks,
    koList,
    kgml,
    orfs,
  });

  const geneCount = Object.keys(index.genes).length;
  const pathwayCount = Object.keys(index.pathways).length;
  if (!geneCount || !pathwayCount) throw new Error('KEGG returned no genes or pathways');

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(index));
  console.log(
    `KEGG index: ${geneCount} genes, ${pathwayCount} pathways, ${kgml.size} maps with gene boxes` +
      (failed ? `, ${failed} maps without KGML` : '') + '.',
  );
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  if (soft) {
    console.warn(`KEGG index not rebuilt: ${message}${existsSync(OUT) ? ' (keeping the cached file)' : ''}`);
    process.exit(0);
  }
  console.error(message);
  process.exit(1);
});
