// Pure parsers for KEGG REST text and KGML, shared by the build script
// (scripts/build-kegg.mjs) and the tests. No imports so Node can load this
// file directly with --experimental-strip-types.

/** One gene box on a pathway map: centre x/y, width, height, and the ORFs it stands for. */
export type KeggBox = [x: number, y: number, w: number, h: number, orfs: string[]];

export interface KeggPathway {
  /** Map title without the organism suffix. */
  t: string;
  /** PNG the KGML coordinates refer to. */
  img: string | null;
  /** Gene boxes drawn on the map (empty for global overview maps). */
  b: KeggBox[];
}

export interface KeggGene {
  /** Pathway numbers, e.g. "00020". */
  p?: string[];
  /** KEGG Orthology ids, e.g. "K00031". */
  k?: string[];
  /** EC numbers, e.g. "1.1.1.42". */
  e?: string[];
}

export interface KeggIndex {
  source: string;
  org: string;
  builtAt: string;
  pathways: Record<string, KeggPathway>;
  genes: Record<string, KeggGene>;
  /** KO id -> name/definition, only for KOs used by a gene. */
  ko: Record<string, string>;
}

/** Two-column KEGG REST output ("a\tb" per line). */
export function parseTsvPairs(text: string): [string, string][] {
  const out: [string, string][] = [];
  for (const line of text.split(/\r?\n/)) {
    const tab = line.indexOf('\t');
    if (tab <= 0) continue;
    const a = line.slice(0, tab).trim();
    const b = line.slice(tab + 1).trim();
    if (a && b) out.push([a, b]);
  }
  return out;
}

/** "mtu:Rv0066c" -> "Rv0066c"; other prefixes are kept as the bare id. */
export function stripPrefix(id: string): string {
  const colon = id.indexOf(':');
  return colon === -1 ? id : id.slice(colon + 1);
}

/** "path:mtu00020" or "mtu00020" -> "00020". */
export function pathwayNumber(id: string): string | null {
  const m = /(\d{5})$/.exec(stripPrefix(id));
  return m ? m[1] : null;
}

/** Global and overview maps (011xx, 012xx) have no per-gene boxes worth drawing. */
export function isOverviewMap(number: string): boolean {
  return /^01[12]\d\d$/.test(number);
}

/** Pathway title without the " - Mycobacterium tuberculosis H37Rv" suffix. */
export function cleanPathwayTitle(title: string): string {
  return title.replace(/\s+-\s+Mycobacterium tuberculosis.*$/i, '').trim();
}

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return m ? decodeXml(m[1]) : null;
}

function decodeXml(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** Only allow https images on KEGG's own hosts. */
export function safeKeggImage(url: string | null): string | null {
  if (!url) return null;
  const https = url.replace(/^http:\/\//i, 'https://');
  try {
    const parsed = new URL(https);
    if (parsed.protocol !== 'https:') return null;
    if (!/(^|\.)kegg\.jp$|(^|\.)genome\.jp$/i.test(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export interface ParsedKgml {
  title: string | null;
  image: string | null;
  boxes: KeggBox[];
}

/** Gene boxes from a KGML file. Entries without rectangle graphics are skipped. */
export function parseKgml(xml: string, org = 'mtu'): ParsedKgml {
  const pathwayTag = /<pathway\b[^>]*>/.exec(xml)?.[0] ?? '';
  const title = attr(pathwayTag, 'title');
  const image = safeKeggImage(attr(pathwayTag, 'image'));
  const boxes: KeggBox[] = [];
  const seen = new Set<string>();
  const entryRe = /<entry\b([^>]*?)(\/>|>([\s\S]*?)<\/entry>)/g;
  let m: RegExpExecArray | null;
  while ((m = entryRe.exec(xml))) {
    const head = `<entry${m[1]}>`;
    if (attr(head, 'type') !== 'gene') continue;
    const names = (attr(head, 'name') ?? '').split(/\s+/).filter((n) => n.startsWith(`${org}:`));
    const orfs = [...new Set(names.map(stripPrefix))];
    if (!orfs.length) continue;
    const body = m[3] ?? '';
    const graphicsRe = /<graphics\b[^>]*>/g;
    let g: RegExpExecArray | null;
    while ((g = graphicsRe.exec(body))) {
      const tag = g[0];
      const type = attr(tag, 'type') ?? 'rectangle';
      if (type !== 'rectangle' && type !== 'roundrectangle') continue;
      const x = Number(attr(tag, 'x'));
      const y = Number(attr(tag, 'y'));
      const w = Number(attr(tag, 'width'));
      const h = Number(attr(tag, 'height'));
      if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) continue;
      const key = `${x},${y},${w},${h},${orfs.join(',')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      boxes.push([x, y, w, h, orfs]);
    }
  }
  return { title, image, boxes };
}

function pushUnique(list: string[] | undefined, value: string): string[] {
  const out = list ?? [];
  if (!out.includes(value)) out.push(value);
  return out;
}

export interface KeggSources {
  org: string;
  builtAt: string;
  /** list/pathway/{org} */
  pathwayList: string;
  /** link/pathway/{org} */
  pathwayLinks: string;
  /** link/ko/{org} */
  koLinks?: string;
  /** link/enzyme/{org} */
  ecLinks?: string;
  /** list/ko (filtered to used KOs) */
  koList?: string;
  /** pathway number -> KGML text */
  kgml: Map<string, string>;
  /** ORFs in the catalog; genes outside it are dropped. */
  orfs?: Set<string>;
}

export function buildKeggIndex(src: KeggSources): KeggIndex {
  const keep = (orf: string) => !src.orfs || src.orfs.has(orf);
  const genes: Record<string, KeggGene> = {};
  const gene = (orf: string) => (genes[orf] ??= {});

  const pathways: Record<string, KeggPathway> = {};
  for (const [id, title] of parseTsvPairs(src.pathwayList)) {
    const n = pathwayNumber(id);
    if (!n) continue;
    pathways[n] = { t: cleanPathwayTitle(title), img: null, b: [] };
  }

  for (const [g, p] of parseTsvPairs(src.pathwayLinks)) {
    const orf = stripPrefix(g);
    const n = pathwayNumber(p);
    if (!n || !keep(orf)) continue;
    pathways[n] ??= { t: `Pathway ${n}`, img: null, b: [] };
    gene(orf).p = pushUnique(gene(orf).p, n);
  }

  const usedKo = new Set<string>();
  for (const [g, k] of parseTsvPairs(src.koLinks ?? '')) {
    const orf = stripPrefix(g);
    if (!keep(orf)) continue;
    const ko = stripPrefix(k);
    usedKo.add(ko);
    gene(orf).k = pushUnique(gene(orf).k, ko);
  }

  for (const [g, e] of parseTsvPairs(src.ecLinks ?? '')) {
    const orf = stripPrefix(g);
    if (!keep(orf)) continue;
    gene(orf).e = pushUnique(gene(orf).e, stripPrefix(e));
  }

  const ko: Record<string, string> = {};
  for (const [k, name] of parseTsvPairs(src.koList ?? '')) {
    const id = stripPrefix(k);
    if (usedKo.has(id)) ko[id] = name;
  }

  for (const [n, xml] of src.kgml) {
    const parsed = parseKgml(xml, src.org);
    const entry = (pathways[n] ??= { t: parsed.title ? cleanPathwayTitle(parsed.title) : `Pathway ${n}`, img: null, b: [] });
    entry.img = parsed.image;
    entry.b = parsed.boxes
      .map(([x, y, w, h, orfs]): KeggBox => [x, y, w, h, orfs.filter(keep)])
      .filter((box) => box[4].length > 0);
  }

  for (const row of Object.values(genes)) row.p?.sort();

  return {
    source: 'https://rest.kegg.jp',
    org: src.org,
    builtAt: src.builtAt,
    pathways,
    genes,
    ko,
  };
}
