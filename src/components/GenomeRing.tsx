import { useMemo, useRef, useState } from 'react';
import type { Gene, Strand } from '../lib/types';
import { category } from '../lib/categories';
import { href, navigate } from '../lib/router';
import { fmtInt } from '../lib/format';

const SIZE = 460;
const C = SIZE / 2;
const OUT = { inner: 151, outer: 176 }; // + strand
const IN = { inner: 122, outer: 147 }; // - strand
const LABEL_R = 196;
const TWO_PI = Math.PI * 2;

const LANDMARKS = ['Rv0001', 'Rv0667', 'Rv1484', 'Rv1908c', 'Rv2031c', 'Rv3133c', 'Rv3875'];

function polar(r: number, a: number): [number, number] {
  return [C + r * Math.sin(a), C - r * Math.cos(a)];
}

function arc(r0: number, r1: number, a0: number, a1: number): string {
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = polar(r1, a0);
  const [x1, y1] = polar(r1, a1);
  const [x2, y2] = polar(r0, a1);
  const [x3, y3] = polar(r0, a0);
  const f = (n: number) => n.toFixed(2);
  return `M${f(x0)} ${f(y0)}A${r1} ${r1} 0 ${large} 1 ${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}A${r0} ${r0} 0 ${large} 0 ${f(x3)} ${f(y3)}Z`;
}

/** Find the gene on a strand that covers position `pos`, or the closest one within `slack` bp. */
export function geneAt(sorted: Gene[], pos: number, slack: number): Gene | null {
  let lo = 0;
  let hi = sorted.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (sorted[mid].start <= pos) lo = mid;
    else hi = mid - 1;
  }
  let best: Gene | null = null;
  let bestD = slack;
  for (let i = Math.max(0, lo - 2); i <= Math.min(sorted.length - 1, lo + 2); i++) {
    const g = sorted[i];
    const d = pos < g.start ? g.start - pos : pos > g.end ? pos - g.end : 0;
    if (d <= bestD) {
      best = g;
      bestD = d;
      if (d === 0) break;
    }
  }
  return best;
}

export function GenomeRing({ genes }: { genes: Gene[] }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<Gene | null>(null);
  const lastPointer = useRef<string>('mouse');

  const { length, byStrand, paths, ticks, landmarks } = useMemo(() => {
    const length = Math.max(...genes.map((g) => g.end));
    const angle = (bp: number) => (bp / length) * TWO_PI;
    const byStrand: Record<Strand, Gene[]> = { '+': [], '-': [] };
    for (const g of genes) byStrand[g.strand].push(g);
    byStrand['+'].sort((a, b) => a.start - b.start);
    byStrand['-'].sort((a, b) => a.start - b.start);

    // One path per category per strand keeps the DOM small.
    const groups = new Map<string, { color: string; d: string[] }>();
    for (const g of genes) {
      const ring = g.strand === '+' ? OUT : IN;
      const a0 = angle(g.start);
      const a1 = Math.max(angle(g.end), a0 + 0.0016);
      const key = g.category;
      if (!groups.has(key)) groups.set(key, { color: category(g.category).color, d: [] });
      groups.get(key)!.d.push(arc(ring.inner, ring.outer, a0, a1));
    }
    const paths = [...groups.entries()].map(([k, v]) => ({ key: k, color: v.color, d: v.d.join('') }));

    const ticks: { a: number; major: boolean; label: string | null }[] = [];
    for (let bp = 0; bp < length; bp += 100_000) {
      const major = bp % 500_000 === 0;
      ticks.push({ a: angle(bp), major, label: major ? (bp === 0 ? '0' : `${(bp / 1e6).toFixed(1)} Mb`) : null });
    }

    const byOrf = new Map(genes.map((g) => [g.orf, g]));
    const landmarks = LANDMARKS.map((o) => byOrf.get(o))
      .filter((g): g is Gene => Boolean(g))
      .map((g) => {
        const a = angle((g.start + g.end) / 2);
        const ring = g.strand === '+' ? OUT : IN;
        return { g, a, from: polar(ring.outer + 2, a), to: polar(LABEL_R - 8, a), text: polar(LABEL_R, a) };
      });

    return { length, byStrand, paths, ticks, landmarks };
  }, [genes]);

  const pick = (clientX: number, clientY: number): Gene | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const box = svg.getBoundingClientRect();
    const x = ((clientX - box.left) / box.width) * SIZE - C;
    const y = ((clientY - box.top) / box.height) * SIZE - C;
    const r = Math.hypot(x, y);
    if (r < IN.inner - 6 || r > OUT.outer + 8) return null;
    const strand: Strand = r >= (IN.outer + OUT.inner) / 2 ? '+' : '-';
    let a = Math.atan2(x, -y);
    if (a < 0) a += TWO_PI;
    const pos = (a / TWO_PI) * length;
    // About two pixels of slack at the ring's radius.
    const slack = (length / (TWO_PI * OUT.outer)) * (SIZE / box.width) * 2;
    return geneAt(byStrand[strand], pos, slack);
  };

  const hoverArc = hover
    ? (() => {
        const ring = hover.strand === '+' ? OUT : IN;
        const a0 = (hover.start / length) * TWO_PI;
        const a1 = Math.max((hover.end / length) * TWO_PI, a0 + 0.006);
        const mid = (a0 + a1) / 2;
        return { d: arc(ring.inner - 4, ring.outer + 4, mid - Math.max(0.006, (a1 - a0) / 2), mid + Math.max(0.006, (a1 - a0) / 2)), mid };
      })()
    : null;

  return (
    <div className="genome-ring">
      <div className="ring-stage">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="img"
        aria-label={`Circular map of the H37Rv chromosome with ${fmtInt(genes.length)} genes, coloured by functional class`}
        onPointerMove={(e) => {
          lastPointer.current = e.pointerType;
          if (e.pointerType === 'mouse') setHover(pick(e.clientX, e.clientY));
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') setHover(null);
        }}
        onPointerDown={(e) => {
          lastPointer.current = e.pointerType;
        }}
        onClick={(e) => {
          const g = pick(e.clientX, e.clientY);
          if (!g) {
            setHover(null);
            return;
          }
          // On touch, the first tap shows the gene and a second tap on it opens it.
          if (lastPointer.current !== 'mouse' && hover?.orf !== g.orf) {
            setHover(g);
            return;
          }
          navigate(`gene/${g.orf}`);
        }}
        style={{ cursor: hover ? 'pointer' : 'default' }}
      >
        <circle className="ring-track" cx={C} cy={C} r={(OUT.inner + OUT.outer) / 2} strokeWidth={OUT.outer - OUT.inner} />
        <circle className="ring-track" cx={C} cy={C} r={(IN.inner + IN.outer) / 2} strokeWidth={IN.outer - IN.inner} />

        <g className="ring-genes">
          {paths.map((p) => (
            <path key={p.key} d={p.d} fill={p.color} />
          ))}
        </g>

        <g className="ring-ticks">
          {ticks.map((t) => {
            const [x0, y0] = polar(IN.inner - 3, t.a);
            const [x1, y1] = polar(IN.inner - (t.major ? 11 : 6), t.a);
            const [tx, ty] = polar(IN.inner - 15, t.a);
            const side = Math.sin(t.a);
            const anchor = side > 0.35 ? 'end' : side < -0.35 ? 'start' : 'middle';
            return (
              <g key={t.a}>
                <line x1={x0} y1={y0} x2={x1} y2={y1} className={t.major ? 'tick major' : 'tick'} />
                {t.label ? (
                  <text x={tx} y={ty} className="tick-label" textAnchor={anchor} dominantBaseline="middle">{t.label}</text>
                ) : null}
              </g>
            );
          })}
        </g>

        <g className="ring-landmarks">
          {landmarks.map(({ g, a, from, to, text }) => {
            const right = Math.sin(a) >= 0;
            return (
              <a key={g.orf} href={href(`gene/${g.orf}`)} onClick={(e) => e.stopPropagation()}>
                <line x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]} className="landmark-line" />
                <circle cx={to[0]} cy={to[1]} r={2.2} className="landmark-dot" />
                <text
                  x={text[0] + (right ? 2 : -2)}
                  y={text[1]}
                  textAnchor={right ? 'start' : 'end'}
                  dominantBaseline="middle"
                  className="landmark-label"
                >
                  {g.gene ?? g.orf}
                </text>
              </a>
            );
          })}
        </g>

        {hoverArc ? <path d={hoverArc.d} className="ring-hover" /> : null}

      </svg>

      <div className="ring-center" aria-live="polite">
        {hover ? (
          <>
            <div className="ring-name">{hover.gene ?? hover.orf}</div>
            <div className="ring-meta mono">
              {hover.orf} · {fmtInt(hover.start)}–{fmtInt(hover.end)} ({hover.strand})
            </div>
            <div className="ring-ann">{hover.annotation || 'No product description.'}</div>
            <div className="ring-cat">
              <span className="dot" style={{ background: category(hover.category).color }} /> {category(hover.category).short}
            </div>
          </>
        ) : (
          <>
            <div className="ring-name">H37Rv</div>
            <div className="ring-meta">
              {(length / 1e6).toFixed(2)} Mb · {fmtInt(genes.length)} genes
            </div>
            <div className="ring-hint">Point at the ring to see a gene. Click to open it.</div>
          </>
        )}
      </div>
      </div>
      <p className="ring-key">Outer ring: forward strand. Inner ring: reverse strand. Colours match the classes below.</p>
    </div>
  );
}
