/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * The Music Genre Lineage Atlas — main interactive component.
 *
 * Ported faithfully from the Claude Design prototype (design-handoff/project/The Lineage Atlas.dc.html).
 * Deliberately a class component: the map's pan/zoom/pinch transform and hover highlighting are written
 * imperatively to the DOM (never through setState) because a React re-render of ~200 nodes and ~650 edges
 * repaints staggered over several frames and reads as flicker. Everything else is ordinary React state.
 */
import React from 'react';
import { atlasData } from './data';
import { GEAR_KINDS } from './data/types';
import type { Edge, Family, FamilyId, Gear, GearKind, Genre, Journey, Rel, Role, Source } from './data';
import { css } from './css';
import { titleScale, titleStyle } from './titleStyles';

type GNode = Genre & { x: number; y: number; _root?: boolean };
/** Edge with precomputed world-space geometry: _p = cubic control points [x0,y0,c1x,c1y,c2x,c2y,x1,y1], _bb = bbox. */
type GEdge = Edge & { _i: string; _mx: number; _my: number; _p: number[]; _bb: number[]; _color: string; _dash: number[] };
type Fam = Family & { y: number };

interface State {
  year: number;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  /** the gear whose page is open: at most one of these three is set */
  gearId: string | null;
  hoverNodeId: string | null;
  mode: 'explore' | 'journey';
  activeJourney: Journey | null;
  journeyStep: number;
  breadcrumb: string[];
  showPaths: boolean;
  showListen: boolean;
  playing: boolean;
  bridgeMode: boolean;
  focusFam: FamilyId | null;
  openTrait: string | null;
  legendOpen: boolean;
  legendKey: boolean;
  isMobile: boolean;
  query: string;
  svc: string;
  isFs: boolean;
  immersive: boolean;
  /** the year slider is open; shut, it is one button among the zoom buttons */
  timeline: boolean;
  sheetFull: boolean;
}

// Search compares folded text: a phone types curly quotes and long dashes, makes accents awkward and invites leaving
// punctuation out, while the data holds whichever form the name is printed in ("Guns N' Roses", "Björk", "Hip-Hop",
// "T. Rex", "Mumford & Sons"). Both sides are folded, so any of those spellings finds the others: accents go (NFD splits
// an accented letter into the letter and its mark; the dotless i has none), quotes, apostrophes, full stops, commas,
// "!" and "?" are dropped, hyphens, slashes, colons and brackets become a space, and "&" reads as "and". A name that is nothing but
// punctuation ("!!!") keeps its plain lower-case form.
const fold = (t: string) => {
  const a = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\u0131/g, 'i').replace(/[\u2018\u2019\u201b\u02bc\u2032\u00b4`]/g, "'").replace(/[\u201c\u201d\u201f\u2033]/g, '"').replace(/[\u2010-\u2015\u2212]/g, '-');
  return a.replace(/['".!?,]/g, '').replace(/&/g, ' and ').replace(/[-/:()[\]]/g, ' ').replace(/\s+/g, ' ').trim() || a.trim();
};
/** Words people search gear by, besides the kinds' own names. */
const KIND_WORDS = new Map<string, GearKind[]>(Object.entries({
  amp: ['Amplifier'], mic: ['Microphone'], synth: ['Synthesizer'], fx: ['Pedal', 'Effect'], effect: ['Pedal', 'Effect'], 'effects pedal': ['Pedal'], 'guitar pedal': ['Pedal'],
  'guitar amp': ['Amplifier'], rack: ['Studio gear'], rackmount: ['Studio gear'], 'rack mount': ['Studio gear'], outboard: ['Studio gear'], studio: ['Studio gear'], plugin: ['Software'], vst: ['Software'], daw: ['Software'],
} as Record<string, GearKind[]>));
/** The kinds of gear a folded query names, singular or plural: "amps", "drum machine". */
const gearKinds = (q: string): GearKind[] => [q, q.replace(/s$/, '')].map((w) => KIND_WORDS.get(w) || GEAR_KINDS.filter((k) => k.toLowerCase() === w)).find((l) => l.length) || [];
const MAKERS = [...new Set(atlasData.gear.flatMap((x) => x.maker))].map((name) => ({ name, key: fold(name) }));
/** Other names people search a maker by. */
const MAKER_WORDS = new Map<string, string>(Object.entries({ ehx: 'Electro-Harmonix', mesa: 'Mesa/Boogie', boogie: 'Mesa/Boogie', 'dave smith': 'Sequential', 'dave smith instruments': 'Sequential', dsi: 'Sequential', 'sequential circuits': 'Sequential', ni: 'Native Instruments', emu: 'E-mu', nord: 'Clavia', propellerhead: 'Reason Studios' }));
/** The gear a folded query asks for by its maker, with a kind or without ("fender", "fend", "fender amps", "roland drum
 *  machines", "fender bass"), or by a family of models ("offset guitars"): a test for one piece, or null where it names neither. */
const gearFamily = (p: string): ((x: Gear) => boolean) | null => {
  if (p.length < 2) return null;
  const named = (w: string) => MAKER_WORDS.get(w) ? [MAKER_WORDS.get(w)!] : MAKERS.filter((m) => m.key === w).map((m) => m.name);
  const of = (makers: string[], kinds?: GearKind[]) => (x: Gear) => x.maker.some((m) => makers.includes(m)) && (!kinds || kinds.includes(x.kind));
  if (named(p).length) return of(named(p));
  for (let i = p.indexOf(' '); i > 0; i = p.indexOf(' ', i + 1)) {
    const makers = named(p.slice(0, i)), rest = p.slice(i + 1), kinds = gearKinds(rest); if (!makers.length) continue;
    if (kinds.length) return of(makers, kinds);
    // any other word after the maker, or the start of one, is looked for in the piece's names, kind and family: "fender bass", "linn drum", "fender am"
    const by = of(makers), has = (x: Gear) => { const text = ' ' + fold([x.name, x.aka, x.kind, x.line].join(' ')); return by(x) && rest.split(' ').every((w) => text.indexOf(' ' + w) >= 0); };
    if (atlasData.gear.some(has)) return has;
  }
  if (p.length < 3) return null;
  const makers = MAKERS.filter((m) => m.key.indexOf(p) === 0).map((m) => m.name);
  if (makers.length) return of(makers);
  const inLine = (x: Gear) => !!x.line && fold(x.line).indexOf(p) === 0;
  return atlasData.gear.some(inLine) ? inLine : null;
};
/** A genre, a link or a piece of gear is open in the side panel (on a phone, the sheet). */
const panelOpen = (s: State) => !!(s.selectedNodeId || s.selectedEdgeId || s.gearId);

/** Display tweaks that were exposed as editor props in the prototype. */
const DIM_INACTIVE = 0.22;
const ALWAYS_LABELS = false;
/** Resting opacity of the trunk lineage (each genre's main parent link); every other edge stays a faint trace. */
const REST_TRUNK = 0.5;

const REL_LABEL: Record<Rel, string> = { origin: 'Historical origin', stylistic: 'Stylistic influence', production: 'Production influence', scene: 'Scene adjacency', revival: 'Revival / reinterpretation', bridge: 'Cross-family bridge' };
const STATUS_MAP: Record<Role, string> = { foundational: 'Foundational', branch: 'Branch-forming', classic: 'Classic', hybrid: 'Hybrid genre', revival: 'Revivalist', rising: 'Emerging' };
const SVCS = [
  { k: 'spotify', n: 'Spotify', c: '#1ed760', tint: 'rgba(30,215,96,.14)' },
  { k: 'apple', n: 'Apple Music', c: '#fa586a', tint: 'rgba(250,88,106,.14)' },
  { k: 'bandcamp', n: 'Bandcamp', c: '#63b1c0', tint: 'rgba(99,177,192,.14)' },
  { k: 'youtube', n: 'YouTube', c: '#ff4e45', tint: 'rgba(255,78,69,.14)' },
];
/** One variable-width grotesque does everything: condensed + heavy for names and headings, regular for prose and UI,
 *  tabular figures for years. Width is set with font-stretch, never by swapping families. */
const UI = "'Archivo',system-ui,sans-serif";
/** Small condensed capitals used for section heads and metadata tags. */
const TAG: React.CSSProperties = { fontFamily: UI, fontStretch: '80%', fontWeight: 700, letterSpacing: '.07em', textTransform: 'uppercase' };
/** Condensed display face for genre names and titles. */
const DISPLAY: React.CSSProperties = { fontFamily: UI, fontStretch: '72%', fontWeight: 800, letterSpacing: '-.005em', textTransform: 'uppercase' };
/** Running prose (definitions, journey narration, edge notes). */
const PROSE: React.CSSProperties = { fontFamily: UI, fontWeight: 400 };

/** Zoom-dependent map labels. Tier t applies while LOD_K[t] <= k < LOD_K[t+1]. Inside a tier every name is drawn
 *  LOD_S[t] times its world size, which keeps it between roughly 11 and 15 screen px however far out the map is
 *  zoomed; the last tier is the natural size. Which names fit at each tier is decided once in computeLod(). The
 *  tier is a data attribute on the world layer and everything else is CSS, so a pinch only restyles the labels
 *  when it crosses a threshold. */
const LOD_K = [0, 0.16, 0.215, 0.29, 0.39, 0.52, 0.70, 0.92];
const LOD_LAST = LOD_K.length - 1;
const LOD_S = LOD_K.map((k, i) => (i === LOD_LAST ? 1 : Math.round((11.5 / (12.5 * Math.max(k, 0.125))) * 100) / 100));
/** The year under a name is dropped while names are drawn larger than this. */
const LOD_YEAR_MAX_S = 2;
/** Far-out tiers name landmarks only: the first N genres in priority order may be named at each tier, so empty
 *  corners of the map are not filled with minor names while the map is small. */
const LOD_CAP = [45, 60, 85, 125, 175];
/** What `wellKnown` in a genre's record adds to its rank for a name, in links: link count says how connected a genre is
 *  here, not how famous it is (Chanson arrived with seven links and took Flamenco's name off the farthest zoom). */
const WELL_KNOWN = 4;
/** Lane labels (a family's name at the head of its row, and the heading of the antecedents stem) are drawn at a
 *  readable size at every tier as well. Far out they shorten to one word ("Soul"); from BAND_FULL_MAX_S in they are
 *  spelled out ("Soul Lineage"). Where each sits at each tier is decided in computeLod(). */
const BAND_PX = 15, BAND_CW = 8.9, BAND_H = 17, BAND_FULL_MAX_S = 1.8;
const BAND_S = LOD_K.map((k, i) => (i === LOD_LAST ? 1 : Math.max(1, Math.round((10.5 / (BAND_PX * Math.max(k, 0.105))) * 100) / 100)));
/** Captions written on the map at their natural size (the notes on the stem and on the 1865 line) are only shown
 *  from this tier in; further out they would be a few unreadable pixels. */
const LOD_NEAR_T = 6;
/** The five antecedents are a set: all of them are named at every zoom, or the stem reads as three anonymous dots
 *  and two named ones. Far out a name is drawn about seven times its world size next to the left edge of the map, so
 *  a long one ("Renaissance Polyphony") is set on two lines, ROOT_NAME_W wide at most, and the discs stand ROOT_GAP
 *  apart, which is what two lines at the farthest tier need to clear the disc below. */
const ROOT_NAME_W = 96, ROOT_GAP = 320;
/** How dense a disc's glass is at each tier: [colour at the lit top, colour at the rim, border]. Far out a disc is a
 *  few pixels across and has to read as a solid dot of its family colour; close in it thins to tinted glass, so a
 *  crowd of discs does not turn into a wall of colour. (The disc sits on the ground colour: lines stop at its rim.) */
const DISC_GLASS = [[0.96, 0.6, 0.9], [0.93, 0.5, 0.86], [0.88, 0.4, 0.82], [0.82, 0.3, 0.76], [0.76, 0.22, 0.7], [0.7, 0.16, 0.66], [0.66, 0.13, 0.62], [0.62, 0.11, 0.6]];
const lodFor = (k: number) => { let t = 0; while (t < LOD_LAST && k >= LOD_K[t + 1]) t++; return t; };
const LOD_CSS = LOD_K.map((_, t) => {
  const hidden = LOD_K.map((__, u) => u).filter((u) => u > t).map((u) => '[data-lod="' + t + '"] [data-lt="' + u + '"]').join(',');
  return '[data-lod="' + t + '"] .gx-nl{transform:scale(' + LOD_S[t] + ');}' // a rule per tier, not an inherited variable: only the names restyle
    + '[data-lod="' + t + '"] .gx-disc{--a1:' + DISC_GLASS[t][0] + ';--a2:' + DISC_GLASS[t][1] + ';--ab:' + DISC_GLASS[t][2] + ';}'
    + (t < LOD_NEAR_T ? '[data-lod="' + t + '"] .gx-near{visibility:hidden;}' : '')
    + (BAND_S[t] > BAND_FULL_MAX_S ? '[data-lod="' + t + '"] .gx-band-f{display:none;}[data-lod="' + t + '"] .gx-band-s{display:inline;}' : '')
    + (hidden ? hidden + '{visibility:hidden;}' : '')
    // a name the tier would hide but a selection, hover or journey lights up is drawn a step smaller than the landmarks
    + (hidden ? hidden.replace(/\] \[data-lt/g, '] .gx-lit [data-lt') + '{transform:scale(' + Math.max(1, Math.round(LOD_S[t] * 72) / 100) + ');}' : '')
    // ...except the selected genre (or the current journey step), whose name is always full size
    + '[data-lod="' + t + '"] .gx-sel .gx-nl{transform:scale(' + LOD_S[t] + ') !important;}'
    // and with gear open, where the map is framed far out and a step smaller would be about 7px on a phone
    + '.gx-gear [data-lod="' + t + '"] .gx-lit .gx-nl{transform:scale(' + LOD_S[t] + ');}'
    + (LOD_S[t] > LOD_YEAR_MAX_S ? '[data-lod="' + t + '"] .gx-ny{visibility:hidden;}' : '');
}).join('\n');
/** Years on the time ruler; the first is where the dated timeline starts. */
const RULER_YEARS = [1865, 1880, 1900, 1910, 1920, 1930, 1940, 1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020];
const rulerPri = (y: number) => (y === 1865 ? -1 : y % 50 === 0 ? 0 : y % 20 === 0 ? 2 : 3); // the timeline's first year is always labelled
/** Dark halo around label glyphs so names stay readable where edges cross them, without a box that hides the lines. */
// A hard outline in the ground colour, with no blur: names are drawn several times their natural size when the map
// is small, and a blurred shadow that large has to be re-rasterised on every zoom step (it stalls iPhone Safari).
const LABEL_HALO = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map((o) => o[0] + 'px ' + o[1] + 'px 0 #0e0d0c').join(', ');

/* The Bridges button's mark: a filled disc and an open one, joined. Two genres of different families, linked. Drawn,
   not a character: the arrow glyph it replaced (U+292C) fell back on the iPhone to a font in which it is a small ×
   and read as "clear the search". (Two discs under an arch were tried first and read as headphones.) */
const BRIDGE_ICON = (
  <svg width="1.25em" height="1.25em" viewBox="0 0 16 16" aria-hidden="true" style={{ flex: '0 0 auto' }}>
    <path d="M5.6 5.6L10.2 10.2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <circle cx="4" cy="4" r="2.3" fill="currentColor" /><circle cx="12" cy="12" r="2.1" fill="none" stroke="currentColor" strokeWidth="1.4" />
  </svg>
);
const btnStyle = css("font-family:var(--f);font-size:12.5px;padding:9px 15px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.13);color:#e5e2dc;border-radius:9px;cursor:pointer;display:flex;align-items:center;gap:7px;");
const btnOnStyle = css("font-family:var(--f);font-size:12.5px;padding:9px 15px;background:#edebe8;border:1px solid #edebe8;color:#171614;border-radius:9px;cursor:pointer;font-weight:600;display:flex;align-items:center;gap:7px;");
const ctrlBtn = css('width:40px;height:40px;border-radius:11px;background:#141311;border:1px solid rgba(255,255,255,.11);color:#e5e2dc;font-size:19px;cursor:pointer;line-height:1;');
const sectionHead = css("font-family:var(--f);font-stretch:80%;font-weight:700;font-size:11px;letter-spacing:.07em;color:#6a665d;text-transform:uppercase;margin:26px 0 12px;");
/** The pages a fact was checked against, each once however many passages were taken from it. */
const sourceLine = (list?: Source[]) => (list && list.length > 0 ? (
  <div style={css('font-size:12px;line-height:1.7;color:#8d877b;margin-top:14px;')}>
    {'Sources: '}
    {list.filter((s, i) => list.findIndex((o) => o.u === s.u) === i).map((s, i) => (
      <React.Fragment key={s.u}>{i > 0 ? ' · ' : ''}<a href={s.u} target="_blank" rel="noopener noreferrer" className="hv-white" style={css('color:#b3ada2;text-decoration:underline;text-underline-offset:2px;')}>{s.t}</a></React.Fragment>
    ))}
  </div>
) : null);
const count = (n: number) => n + (n === 1 ? ' genre' : ' genres');
const gearChip = css("font-family:var(--f);font-size:13px;padding:8px 13px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.12);color:#e5e2dc;border-radius:9px;cursor:pointer;");
const gearCard = css('margin-bottom:9px;border:1px solid rgba(255,255,255,.09);border-radius:11px;');
const legendRow = css('display:flex;align-items:center;gap:9px;margin-bottom:7px;');
const legendTxt = css('font-size:11.5px;color:#d5d0c7;');
const roleRow = css('display:flex;align-items:center;gap:7px;');
const roleTxt = css('font-size:11px;color:#d5d0c7;');
const panelStyle = css('position:absolute;top:0;right:0;height:100%;width:408px;z-index:34;background:#12110f;border-left:1px solid rgba(255,255,255,.09);overflow-y:auto;box-shadow:-24px 0 70px rgba(0,0,0,.5);');
const sheetHandleBtn = css('display:flex;flex-direction:column;align-items:center;gap:7px;width:100%;background:none;border:none;cursor:pointer;padding:0 0 14px;margin-top:-12px;');

export class Atlas extends React.Component<Record<string, never>, State> {
  viewportRef = React.createRef<HTMLDivElement>();
  worldRef = React.createRef<HTMLDivElement>();
  rootRef = React.createRef<HTMLDivElement>();
  canvasRef = React.createRef<HTMLCanvasElement>();
  rulerRef = React.createRef<HTMLDivElement>();

  view = { x: 0, y: 0, k: 0.5 };
  dragging = false;
  WW = 3600; WH = 3760; PX0 = 160; PX1 = 560; MX0 = 760; RX = 360; LBX = 156; KMAX = 2.0;
  minYear = 1865; maxYear = 2027;
  // The time scale: [year, fraction of the map's width]. It is not linear: a stretch gets width for the genres in it.
  // The map itself cannot get wider (WW): on a phone the whole-map fit is already at the smallest scale that keeps
  // names readable (see fitCalc), so width for one stretch comes from another. 1897–1945 is narrow (15 genres) and
  // 2000–2026 wide (over 60). 1865–1897 keeps 0.08: with less, Ragtime stands beside the antecedents' names and the
  // Jazz lane label has nowhere to go at the far zoom tiers. 1945–1992 have the widths the rock row was laid out with.
  // The fractions are of the width 1865–2026 was given, and stay that: a new last year is added past 1, at the pace of
  // 2010–2026 (0.117 / 16 a year), into the blank margin right of the newest genres, so no genre moves when the
  // year turns. That margin is 170px at 2026 and takes about 19.5px a year; a genre's name must end 8px inside it.
  CP: [number, number][] = [[1865, 0], [1897, 0.08], [1915, 0.13], [1935, 0.195], [1945, 0.24], [1955, 0.32], [1965, 0.40], [1972, 0.48], [1978, 0.55], [1985, 0.63], [1992, 0.71], [2000, 0.788], [2010, 0.883], [2026, 1], [2027, 1 + 0.117 / 16]];

  FAM: Record<string, Fam> = {};
  famOrder: FamilyId[] = [];
  GENRES: GNode[] = [];
  EDGES: GEdge[] = [];
  JOURNEYS: Journey[] = [];
  byId: Record<string, GNode> = {};
  outDeg: Record<string, number> = {};
  inDeg: Record<string, number> = {};
  backbone: Record<string, boolean> = {};
  /** Each genre's single strongest incoming link (origin and same-family preferred): the lineage drawn at rest. */
  trunk: Record<string, boolean> = {};
  /** Label priority order (0 = most prominent) and the coarsest zoom tier at which each genre's name is shown. */
  rank: Record<string, number> = {};
  labelTier: Record<string, number> = {};
  /** Each name's natural width and height in px, as computeLod reckons them (used again to frame a journey step). */
  nameBox: Record<string, { w: number; h: number }> = {};
  artistMap: Record<string, { name: string; ids: string[] }> = {};
  gearById: Record<string, Gear> = {};
  /** Genre id → the gear that shaped it, by kind (GEAR_KINDS), then in the order of data/gear.json. */
  gearOf: Record<string, Gear[]> = {};
  /** Genre id → the gear its artists often use, most used first. */
  usedOf: Record<string, { x: Gear; n: number }[]> = {};
  rootSpan = { y0: 0, y1: 0 };

  private _ready = false;
  private _ptrs: Record<string, { x: number; y: number }> = {};
  private _pinch: { dist: number; k: number; vx: number; vy: number } | null = null;
  private _glide: number | null = null;
  private _vel = { x: 0, y: 0 };
  private _last: { x: number; y: number; t: number } | null = null;
  private _start = { x: 0, y: 0, vx: 0, vy: 0 };
  private _moved = false;
  private _suppressClick = false;
  private _padUntil = 0;
  private _t: ReturnType<typeof setInterval> | undefined;
  private _pos = 0;
  private _focusT = 0;
  private _focusTick: ReturnType<typeof setInterval> | undefined;
  private _hoverT: ReturnType<typeof setTimeout> | undefined;
  private _hoverId: string | null = null;
  private _hoverDimOn = false;
  private _hEls: { nodes: HTMLElement[] } | null = null;
  // Edge rendering state: target/current opacity per edge (animated in drawEdges), plus per-edge width/label opacity.
  private _edgeTarget = new Float32Array(0);
  private _edgeCur = new Float32Array(0);
  private _edgeStyle: { w: number; lop: number }[] = [];
  private _hoverEdgeId: string | null = null;
  /** Genres currently drawn at full opacity (from the last render, or the hovered neighbourhood); only these block edge labels. */
  private _litRender: Set<string> | null = null;
  private _litHover: Set<string> | null = null;
  private _drawReq: number | null = null;
  private _animUntil = 0;
  private _perfOn = false;
  private _fitDone = false;
  private _rulerK = -1;
  private _onDown!: (e: PointerEvent) => void;
  private _onMove!: (e: PointerEvent) => void;
  private _onUp!: (e: PointerEvent) => void;
  private _onCancel!: (e: PointerEvent) => void;
  private _onWheel!: (e: WheelEvent) => void;
  private _onClickCapture!: (e: MouseEvent) => void;
  private _onGesture!: (e: Event) => void;
  private _onCtx!: (e: MouseEvent) => void;
  private _onTm!: (e: TouchEvent) => void;
  private _onResize!: () => void;
  private _onFs!: () => void;

  constructor(props: Record<string, never>) {
    super(props);
    const mob = typeof window !== 'undefined' && window.innerWidth <= 720;
    let svc = 'spotify';
    try { svc = localStorage.getItem('la-svc') || 'spotify'; } catch { /* private mode */ }
    this.state = { year: this.maxYear, selectedNodeId: null, selectedEdgeId: null, gearId: null, hoverNodeId: null, mode: 'explore', activeJourney: null, journeyStep: 0, breadcrumb: [], showPaths: false, showListen: false, playing: false, bridgeMode: false, focusFam: null, openTrait: null, legendOpen: !mob, legendKey: false, isMobile: mob, query: '', svc, isFs: false, immersive: false, timeline: false, sheetFull: false };
  }

  // ── data + layout ────────────────────────────────────────────────────────
  ensureData(): boolean {
    if (this._ready) return true;
    const D = atlasData;
    this.FAM = {};
    D.families.forEach((f) => { this.FAM[f.id] = { ...f }; });
    this.famOrder = D.families.map((f) => f.id);
    this.GENRES = D.genres.map((g) => ({ ...g, x: 0, y: 0 }));
    this.EDGES = D.edges.map((e, i) => ({ ...e, _i: 'ed' + i, _mx: 0, _my: 0, _p: [], _bb: [], _color: '', _dash: [] }));
    this._edgeTarget = new Float32Array(this.EDGES.length); this._edgeCur = new Float32Array(this.EDGES.length);
    this._edgeStyle = this.EDGES.map(() => ({ w: 1, lop: 0 }));
    this.JOURNEYS = D.journeys;
    this.byId = {}; this.outDeg = {}; this.inDeg = {};
    // Densest rows (rock, electronic) get extra height so the declutter pass can separate them without crossing dividers.
    const extra: Record<string, number> = { rock: 90, metal: 90, electronic: 70, roots: 70 };
    let acc = 0;
    this.famOrder.forEach((k) => { acc += extra[k] || 0; this.FAM[k].y += acc; });
    // A row's lane runs from midway to the row above to midway to the row below. The rows that hold the most genres
    // (rock 72, electronic 53, against 9 to 34 elsewhere) then run further down (GROW): the same room per genre as
    // the others is what lets a genre sit in its own row on its own year. A row grows downward only, so its top, the
    // line its yOff values are measured from and every row above it stay where they were; rows below start lower.
    const GROW: Record<string, number> = { rock: 400, electronic: 500 };
    const fo0 = this.famOrder; this.LANE = {};
    fo0.forEach((k, i) => { const y = this.FAM[k].y, py = i > 0 ? this.FAM[fo0[i - 1]].y : y - 420, ny = i < fo0.length - 1 ? this.FAM[fo0[i + 1]].y : y + 420; this.LANE[k] = { lo: (py + y) / 2, hi: (y + ny) / 2 }; });
    let down = 0;
    fo0.forEach((k) => { this.FAM[k].y += down; this.LANE[k].lo += down; down += GROW[k] || 0; this.LANE[k].hi += down; });
    this.WH = this.FAM[this.famOrder[this.famOrder.length - 1]].y + 440;
    this.GENRES.forEach((g) => { this.byId[g.id] = g; g.x = this.xFromYear(g.year); g.y = this.FAM[g.fam].y + (g.yOff || 0); });
    // Pre-1865 art-music roots form a single vertical stem (positioned after the rows are compacted below)
    const roots = this.GENRES.filter((g) => g.year < 1865).sort((a, b) => a.year - b.year);
    roots.forEach((g) => { g._root = true; });
    this.EDGES.forEach((e) => { this.outDeg[e.from] = (this.outDeg[e.from] || 0) + 1; this.inDeg[e.to] = (this.inDeg[e.to] || 0) + 1; });
    this.declutter();
    this.famOrder.forEach((k) => { let sx = Infinity; this.GENRES.forEach((g) => { if (g.fam === k && !g._root) sx = Math.min(sx, g.x); }); this.famStart[k] = sx === Infinity ? this.MX0 : sx; });
    this.famOrder.forEach((k) => { let fy = Infinity; this.GENRES.forEach((g) => { if (g.fam === k && !g._root) fy = Math.min(fy, g.year); }); this.famYear[k] = fy; });
    const mid = (this.FAM[this.famOrder[0]].y + this.FAM[this.famOrder[this.famOrder.length - 1]].y) / 2, gap = ROOT_GAP;
    const ry0 = mid - (roots.length - 1) * gap / 2;
    roots.forEach((g, i) => { g.x = this.RX; g.y = ry0 + i * gap; });
    this.rootSpan = { y0: ry0 - 150, y1: ry0 + (roots.length - 1) * gap + 120 };
    this.EDGES.forEach((e) => {
      const a = this.byId[e.from], b = this.byId[e.to];
      const dx = b.x - a.x; // geometry is static — compute once, not per render
      e._p = [a.x, a.y, a.x + dx * 0.42, a.y, a.x + dx * 0.58, b.y, b.x, b.y];
      e._bb = [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)];
      e._mx = (a.x + b.x) / 2; e._my = (a.y + b.y) / 2 - 7;
      e._color = this.hex(a.fam); e._dash = this.dashArr(e.rel);
    });
    // Main lineage: each genre's strongest same-family parent link (origin preferred), used when a family is focused.
    this.backbone = {};
    const bestIn: Record<string, { e: GEdge; sc: number }> = {};
    this.EDGES.forEach((e) => {
      const a = this.byId[e.from], b = this.byId[e.to]; if (a.fam !== b.fam) return;
      const sc = (e.rel === 'origin' ? 10 : 0) + (e.strength || 0); const cur = bestIn[e.to]; if (!cur || sc > cur.sc) bestIn[e.to] = { e, sc };
    });
    Object.keys(bestIn).forEach((k) => { this.backbone[bestIn[k].e._i] = true; });
    this.trunk = {};
    const bestAny: Record<string, { e: GEdge; sc: number }> = {};
    this.EDGES.forEach((e) => {
      if (e.rel === 'scene' || e.rel === 'bridge') return; // adjacency and cross-family links are not descent
      const a = this.byId[e.from], b = this.byId[e.to];
      const sc = (e.rel === 'origin' ? 10 : 0) + (a.fam === b.fam ? 3 : 0) + (e.strength || 0); const cur = bestAny[e.to]; if (!cur || sc > cur.sc) bestAny[e.to] = { e, sc };
    });
    Object.keys(bestAny).forEach((k) => { this.trunk[bestAny[k].e._i] = true; });
    this.computeLod();
    // Artist search index: curated index (primary genre first, parents as roll-up) merged with each genre's representative artists
    this.artistMap = {};
    const addArtist = (name: string, gid: string) => { if (!this.byId[gid]) return; const k = fold(name); const rec = this.artistMap[k] || (this.artistMap[k] = { name, ids: [] }); if (rec.ids.indexOf(gid) < 0) rec.ids.push(gid); };
    Object.keys(D.artistIndex).forEach((name) => { D.artistIndex[name].forEach((gid) => addArtist(name, gid)); });
    this.GENRES.forEach((g) => { (g.artists || []).forEach((a) => addArtist(a, g.id)); });
    this.gearById = {}; this.gearOf = {}; this.usedOf = {};
    D.gear.forEach((x) => { this.gearById[x.id] = x; x.genres.forEach((l) => { (this.gearOf[l.id] = this.gearOf[l.id] || []).push(x); }); (x.used || []).forEach((l) => { (this.usedOf[l.id] = this.usedOf[l.id] || []).push({ x, n: l.by.length }); }); });
    Object.values(this.gearOf).forEach((l) => l.sort((a, b) => GEAR_KINDS.indexOf(a.kind) - GEAR_KINDS.indexOf(b.kind)));
    Object.values(this.usedOf).forEach((l) => l.sort((a, b) => b.n - a.n));
    this._ready = true;
    return true;
  }

  // Push apart nodes whose disc + label boxes overlap. Greedy placement: most-connected genres first,
  // each takes the free spot nearest its authored position. Nearest is judged with the date first: a sideways step
  // is costed by the years it stands for (SIDE_PX a year: where the scale is tighter than that a pixel is dearer),
  // so a genre is moved up or down before it is moved off its year. For the same reason it may leave its family's
  // row, by at most SPILL px and at a price (SPILL_COST), when the row is full around its year. Not upward from the
  // first row (TOP_SPILL): above it is the top of the map, and the desktop landing (homeView) starts just over that
  // row, so a genre seated higher stood under the header.
  declutter() {
    const fo = this.famOrder;
    const band = this.LANE;
    const G = this.GENRES.filter((g) => !g._root);
    type NP = { g: GNode; r: number; hw: number; top: number; bot: number; x0: number; y0: number; b: { lo: number; hi: number }; x: number; y: number };
    const N: NP[] = G.map((g) => {
      const r = this.nodeR(g), lw = Math.min(g.name.length * 7.2 + 14, 2 * r + 150), lines = Math.ceil((g.name.length * 7.2) / (2 * r + 150));
      const bd = band[g.fam];
      const lo = Math.min(bd.lo + r + 8, g.y), hi = Math.max(bd.hi - r - 28, g.y);
      return { g, r, hw: Math.max(r + 8, lw / 2), top: r + 6, bot: r + 20 + lines * 15 + 14, x0: g.x, y0: g.y, b: { lo, hi }, x: g.x, y: g.y };
    });
    const XR = 160, GX = 8, GY = 6, SIDE_PX = 60, SPILL = 160, SPILL_COST = 2000, TOP_SPILL = 20;
    N.sort((a, b) => { const da = (this.outDeg[a.g.id] || 0) + (this.inDeg[a.g.id] || 0), db = (this.outDeg[b.g.id] || 0) + (this.inDeg[b.g.id] || 0); return (db - da) || (a.x0 - b.x0); });
    const placed: NP[] = [];
    const hits = (n: NP, x: number, y: number, list: NP[]) => {
      let c = 0;
      for (const p of list) {
        const ox = n.hw + p.hw + GX - Math.abs(x - p.x); if (ox <= 0) continue;
        const oy = Math.min(y + n.bot, p.y + p.bot) - Math.max(y - n.top, p.y - p.top) + GY; if (oy <= 0) continue;
        c += ox * oy;
      }
      return c;
    };
    N.forEach((n) => {
      const near = placed.filter((p) => Math.abs(p.x - n.x0) < XR + n.hw + p.hw + GX);
      const cands: { x: number; y: number; c: number }[] = [];
      const side = SIDE_PX / Math.max(1, this.xFromYear(n.g.year + 0.5) - this.xFromYear(n.g.year - 0.5));
      const up = n.g.fam === fo[0] ? TOP_SPILL : SPILL;
      for (let dy = -(n.y0 - n.b.lo) - up; dy <= n.b.hi - n.y0 + SPILL + 0.01; dy += 10) {
        const out = Math.max(0, n.b.lo - (n.y0 + dy), n.y0 + dy - n.b.hi), spill = out > 0 ? SPILL_COST + out * out : 0;
        for (let dx = -XR; dx <= XR; dx += 12) { const sx = dx * side; cands.push({ x: n.x0 + dx, y: n.y0 + dy, c: dy * dy + 2.2 * sx * sx + spill }); }
      }
      cands.push({ x: n.x0, y: n.y0, c: -1 });
      cands.sort((a, b) => a.c - b.c);
      let best = cands[0], bestHit = Infinity;
      for (const cd of cands) { const h = hits(n, cd.x, cd.y, near); if (h === 0) { best = cd; break; } if (h < bestHit) { bestHit = h; best = cd; } }
      n.g.x = best.x; n.g.y = best.y; n.x = best.x; n.y = best.y; placed.push(n);
    });
  }

  /** Decide, for every zoom tier, which genre names can be drawn at that tier's label scale without colliding.
   *  Names are placed in priority order (foundational, well-connected and well-known genres first). A name is rejected when it
   *  would touch a name already placed or the disc of a more prominent genre (discs stack in the same priority
   *  order, so those are the discs that could cover it), or, at the closer tiers, when it would sit across the middle of any other disc. Tiers are nested: a name shown
   *  at one zoom stays shown at every closer zoom. */
  computeLod() {
    type B = [number, number, number, number];
    const deg = (g: GNode) => (this.outDeg[g.id] || 0) + (this.inDeg[g.id] || 0);
    const pri = (g: GNode) => deg(g) + (g.role === 'foundational' ? 8 : 0) + (g.wellKnown ? WELL_KNOWN : 0);
    const order = this.GENRES.slice().sort((a, b) => (pri(b) - pri(a)) || (a.year - b.year));
    this.rank = {}; this.labelTier = {}; this.nameBox = {};
    const geo = order.map((g, i) => {
      this.rank[g.id] = i;
      const r = this.nodeR(g);
      let maxW = 2 * r + 150, est = g.name.length * 6.5 + 8, lines = Math.ceil(est / maxW);
      if (g._root) { // set on as many lines as ROOT_NAME_W makes of it; its width is that of the longest (about 6px a character)
        let cur = 0, best = 0; lines = 1;
        g.name.split(' ').forEach((wd) => { const l = wd.length * 6; if (cur && cur + 6 + l > ROOT_NAME_W - 8) { best = Math.max(best, cur); cur = l; lines++; } else cur = cur ? cur + 6 + l : l; });
        est = maxW = Math.max(best, cur) + 2;
      }
      this.nameBox[g.id] = { w: Math.min(est, maxW), h: lines * 14 };
      const top = g.y - (2 * r + 8 + lines * 14 + 15) / 2; // the node container (disc, 8px gap, name + year) is centred on (g.x, g.y)
      const cy = top + r, c = r * 0.5;
      return { g, w: Math.min(est, maxW), nameH: lines * 14, ly: top + 2 * r + 8, disc: [g.x - r, top, g.x + r, top + 2 * r] as B, core: [g.x - c, cy - c, g.x + c, cy + c] as B };
    });
    const hit = (a: B, b: B) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
    // Rising genres stack above every other disc (see the node render): their pulsing ring is an animated layer, and
    // anything drawn over an animated layer has to become a layer of its own. On top, nothing is drawn over them.
    const rising: number[] = []; geo.forEach((n, i) => { if (n.g.role === 'rising') rising.push(i); });
    const tier = geo.map((n) => (n.g._root ? 0 : LOD_LAST)); // the antecedents are named from the farthest tier (ROOT_NAME_W)
    // Lane labels: a family's name sits just left of its first genre, the stem's heading above its box. At each tier
    // they take the first spot (nearest first) that is clear of every disc, the stem, the names already showing and
    // each other, and that does not sit where a foundational genre's name goes; the names placed after keep off them.
    const fo = this.famOrder, rs = this.rootSpan, stemBox: B = [this.RX - 170, rs.y0, this.RX + 170, rs.y1];
    const lanes = fo.map((k, fi) => {
      let first = -1; geo.forEach((n, i) => { if (n.g.fam === k && !n.g._root && (first < 0 || n.g.x < geo[first].g.x)) first = i; });
      return { key: k as string, first, sLen: this.FAM[k].short.split(' ')[0].length, fLen: this.FAM[k].short.length, lo: this.LANE[k].lo, hi: this.LANE[k].hi };
    });
    this.bandPos = { stem: [] }; lanes.forEach((l) => { this.bandPos[l.key] = []; });
    for (let t = 0; t <= LOD_LAST; t++) {
      const sc = LOD_S[t], yearH = sc <= LOD_YEAR_MAX_S ? 15 : 0;
      const box = (n: typeof geo[number]): B => [n.g.x - (n.w / 2 + 4) * sc, n.ly - sc, n.g.x + (n.w / 2 + 4) * sc, n.ly + (n.nameH + yearH + 3) * sc];
      const placed: { b: B; i: number }[] = [], cap = LOD_CAP[t] || geo.length;
      geo.forEach((n, i) => { if (tier[i] < t || t === LOD_LAST || n.g._root) placed.push({ b: box(n), i }); });

      const bs = BAND_S[t], bh = BAND_H * bs, bw = (chars: number) => (chars * BAND_CW + 2) * bs;
      const bandFree = (b: B, own: boolean) => {
        if (b[0] < this.LBX - 20 || b[2] > this.WW - 8) return false;
        if (!own && hit(b, stemBox)) return false;
        for (const n of geo) if (hit(b, n.disc)) return false;
        for (const p of placed) if (hit(b, p.b)) return false;
        return true;
      };
      const blocks = (b: B, first: number) => { // names this spot would keep off the map at this tier
        let c = 0;
        geo.forEach((n, i) => { if (tier[i] >= t && i < cap && hit(b, box(n))) c += (n.g.role === 'foundational' || i === first) ? 100 : 3; });
        return c;
      };
      const settle = (key: string, cands: { b: B; x: number; y: number; c: number }[], own: boolean, first: number) => {
        let best: typeof cands[number] | null = null, bestC = 100;
        for (const cd of cands) { if (!bandFree(cd.b, own)) continue; const c = cd.c + blocks(cd.b, first); if (c < bestC) { best = cd; bestC = c; } }
        this.bandPos[key][t] = best ? { x: best.x, y: best.y, s: bs, hide: false } : { x: cands[0].x, y: cands[0].y, s: bs, hide: true };
        if (best) placed.push({ b: best.b, i: -1 });
      };
      { // the stem's heading, left-aligned with its box (only where the caption inside the box is too small to read)
        const w = bw(bs > BAND_FULL_MAX_S ? 11 : 25), x = this.RX - 170;
        const cands = [0, 0.6, 1.2].map((u) => rs.y0 - 6 - bh / 2 - u * bh).concat([0, 0.6].map((u) => rs.y1 + 6 + bh / 2 + u * bh))
          .map((y, ci) => ({ b: [x, y - bh / 2, x + w, y + bh / 2] as B, x, y, c: ci }));
        if (t < LOD_NEAR_T) settle('stem', cands, true, -1); else this.bandPos.stem[t] = { x, y: cands[0].y, s: bs, hide: true };
      }
      lanes.forEach((l) => {
        if (l.first < 0) { this.bandPos[l.key][t] = { x: 0, y: 0, s: bs, hide: true }; return; }
        const n = geo[l.first], r = (n.disc[2] - n.disc[0]) / 2, cx = n.g.x, cy = n.disc[1] + r;
        const w = bw(bs > BAND_FULL_MAX_S ? l.sLen : l.fLen), rx = cx - r - 10 - 4 * bs, y0 = cy - Math.max(0, bh / 2 - r);
        const cands: { b: B; x: number; y: number; c: number }[] = [];
        const add = (x: number, y: number, c: number) => { if (y - bh / 2 >= l.lo - bh * 0.25 && y + bh / 2 <= l.hi + bh * 0.25) cands.push({ b: [x - w, y - bh / 2, x, y + bh / 2], x, y, c }); };
        add(rx, y0, 0);
        [0.6, 1.2, 1.8, 2.4].forEach((u, ui) => { add(rx, y0 - u * bh, ui + 1); add(rx, y0 + u * bh, ui + 1.2); });
        add(cx + r, n.disc[1] - 6 - bh / 2, 1.5); // above the disc
        [0.5, 1, 1.6, 2.3].forEach((f, fi) => [0, 0.6, 1.2].forEach((u, ui) => { add(rx - w * f, y0 - u * bh, 2.5 + fi * 2 + ui); if (u) add(rx - w * f, y0 + u * bh, 2.7 + fi * 2 + ui); }));
        if (!cands.length) cands.push({ b: [rx - w, y0 - bh / 2, rx, y0 + bh / 2], x: rx, y: y0, c: 0 });
        settle(l.key, cands, false, l.first);
      });
      if (t === LOD_LAST) break;

      geo.forEach((n, i) => {
        if (tier[i] < t || i >= cap || n.g._root) return;
        const b = box(n);
        if (b[0] < 8 || b[2] > this.WW - 8) return; // never run off the edge of the map
        for (let j = 0; j < i; j++) if (hit(b, geo[j].disc)) return;
        for (const j of rising) if (j > i && hit(b, geo[j].disc)) return;
        // Once names are near their natural size they may graze a lesser disc but never sit on it. Further out a
        // name is several discs wide, so that rule would leave the landmarks unnamed.
        if (sc <= 3.2) for (let j = i + 1; j < geo.length; j++) if (hit(b, geo[j].core)) return;
        for (const p of placed) if (hit(b, p.b) || (p.i > i && hit(b, geo[p.i].disc))) return;
        tier[i] = t; placed.push({ b, i });
      });
    }
    geo.forEach((n, i) => { this.labelTier[n.g.id] = tier[i]; });
  }
  /** Where each lane label sits at each tier (see computeLod): the right-hand end of a family's name, the left-hand
   *  end of the stem's heading. Handed to the page as CSS, one rule per label and tier. */
  bandPos: Record<string, { x: number; y: number; s: number; hide: boolean }[]> = {};
  /** Where the names of a piece of gear's genres are drawn. All of them are lit, at the landmarks' size and whatever the
   *  tier, so computeLod's promise that no two names overlap does not cover them. A name keeps its place under its
   *  disc where it can; one that would run into another lit name or disc is moved sideways, else beside,
   *  below or above its disc, and not nearer to another lit disc than to its own, or it reads as that one's name.
   *  Worked out per tier and written as CSS (gearCss), like the lane labels: a pinch only switches tier. Returns, per tier, how far each name is moved in map units; one that stays put is left out. */
  private gearNames(gear: Gear) {
    if (this._gearNames && this._gearNames.id === gear.id) return this._gearNames.at;
    type B = [number, number, number, number];
    const area = (a: B, b: B) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
    const gap = (b: B, d: B) => Math.hypot(Math.max(0, d[0] - b[2], b[0] - d[2]), Math.max(0, d[1] - b[3], b[1] - d[3]));
    const list = this.gearGenres(gear).map((id) => this.byId[id]).sort((a, b) => this.rank[a.id] - this.rank[b.id]).map((g) => {
      // nameBox is on the wide side; here that would leave a name moved sideways short of its disc
      const r = this.nodeR(g), h = this.nameBox[g.id].h, n = { w: Math.min(this.nameBox[g.id].w, g.name.length * 5.8 + 6), h }, top = g.y - (2 * r + 8 + h + 15) / 2;
      return { g, r, n, top, ly: top + 2 * r + 8, disc: [g.x - r, top, g.x + r, top + 2 * r] as B };
    });
    const at = LOD_S.map((sc) => {
      const yearH = sc <= LOD_YEAR_MAX_S ? 15 : 0;
      const spots = list.map(({ g, r, n, top, ly }) => {
        const hw = (n.w / 2 + 4) * sc, h = (n.h + yearH + 3) * sc, side = Math.max(0, hw - r * 0.5), up = top - 6 - h - ly;
        const spot = (dx: number, dy: number, c: number) => ({ dx, dy, c, b: [g.x - hw + dx, ly + dy - sc, g.x + hw + dx, ly + dy + h] as B });
        const out = [spot(0, 0, 0)];
        [0.2, 0.4, 0.6, 0.8, 1].forEach((f) => out.push(spot(side * f, 0, f), spot(-side * f, 0, f)));
        [1, -1].forEach((f) => out.push(spot(f * (hw + r), top + r - ly - h / 2, 1.5))); // beside the disc
        [0, 0.5, -0.5, 1, -1].forEach((f) => out.push(spot(side * f, up, 2 + Math.abs(f)), spot(side * f, h, 3 + Math.abs(f))));
        return out;
      });
      // the frame is often as far out as it goes: a name moved past the first or last genre would be under the ruler or the sheet
      const y0 = Math.min(...list.map((n) => n.top)), y1 = Math.max(...spots.map((o) => o[0].b[3]));
      let pick = list.map(() => 0);
      const cost = (i: number, o: number) => {
        const a = spots[i][o]; let c = a.c * 0.01 + (a.b[1] < y0 - 1 || a.b[3] > y1 + 1 ? 60 : 0), own = gap(a.b, list[i].disc), stray = 0;
        list.forEach((m, j) => {
          if (j === i) return;
          c += (area(a.b, spots[j][pick[j]].b) + area(a.b, m.disc)) / (sc * sc);
          const d = gap(a.b, m.disc) - own; if (d < 3 * sc) stray = Math.max(stray, d < 0 ? 40 : 12);
        });
        return c + stray;
      };
      // Each name in turn takes its best place given where the others stand, for a few rounds. Where that ends depends on
      // who goes first, so it is tried from several of them and the best result kept.
      const N = list.length; let best = pick, bestC = Infinity;
      for (let from = 0; from < Math.min(N, 8) && bestC > 0; from++) {
        pick = list.map(() => 0);
        for (let q = 0, moved = true; moved && q < 6; q++) {
          moved = false;
          for (let n = 0; n < N; n++) {
            const i = (from + N - 1 - n + N) % N; let to = pick[i], c = cost(i, to);
            spots[i].forEach((_, o) => { const d = cost(i, o); if (d < c - 1e-6) { to = o; c = d; } });
            if (to !== pick[i]) { pick[i] = to; moved = true; }
          }
        }
        const total = list.reduce((t, _, i) => t + cost(i, pick[i]), 0);
        if (total < bestC) { bestC = total; best = pick; }
      }
      pick = best;
      const o: Record<string, { dx: number; dy: number }> = {};
      list.forEach(({ g }, i) => { const p = spots[i][pick[i]]; if (p.dx || p.dy) o[g.id] = { dx: Math.round(p.dx), dy: Math.round(p.dy) }; });
      return o;
    });
    this._gearNames = { id: gear.id, at };
    return at;
  }
  private _gearNames: { id: string; at: Record<string, { dx: number; dy: number }>[] } | null = null;
  private gearCss(gear: Gear) {
    return this.gearNames(gear).map((o, t) => Object.keys(o).map((id) =>
      '.gx-gear [data-lod="' + t + '"] .gx-lit [data-name="' + id + '"]{transform:translate(' + o[id].dx + 'px,' + o[id].dy + 'px) scale(' + LOD_S[t] + ');}').join('')).join('');
  }
  bandCss() {
    const rule = (p: { x: number; y: number; s: number; hide: boolean }) => '{--bx:' + Math.round(p.x) + 'px;--by:' + Math.round(p.y) + 'px;--bsc:' + p.s + ';' + 'visibility:' + (p.hide ? 'hidden' : 'visible') + ';}';
    return Object.keys(this.bandPos).map((key) => {
      const P = this.bandPos[key]; if (!P.length) return '';
      return '[data-band="' + key + '"]' + rule(P[LOD_LAST]) + P.slice(0, LOD_LAST).map((p, t) => '[data-lod="' + t + '"] [data-band="' + key + '"]' + rule(p)).join('');
    }).join('');
  }

  /** Where each family's content begins (x of its earliest node) so row labels sit next to the lineage, not in empty space. */
  famStart: Record<string, number> = {};
  /** Each family row's lane on the map: its upper and lower edge. */
  LANE: Record<string, { lo: number; hi: number }> = {};
  /** The year of each family's first genre: its lane label appears with it when history is played. */
  famYear: Record<string, number> = {};
  fFromYear(y: number) {
    const cp = this.CP;
    if (y <= cp[0][0]) return cp[0][1];
    if (y >= cp[cp.length - 1][0]) return cp[cp.length - 1][1];
    for (let i = 0; i < cp.length - 1; i++) { if (y >= cp[i][0] && y <= cp[i + 1][0]) { const t = (y - cp[i][0]) / (cp[i + 1][0] - cp[i][0]); return cp[i][1] + t * (cp[i + 1][1] - cp[i][1]); } }
    return 0;
  }
  xFromYear(y: number) {
    const f = this.fFromYear(y);
    if (f < 0) { const f0 = this.CP[0][1]; return this.PX0 + ((f - f0) / (0 - f0)) * (this.PX1 - this.PX0); }
    return this.MX0 + f * (this.WW - this.MX0 - 170);
  }
  posFromYear(y: number) { const cp = this.CP, f0 = cp[0][1]; return (this.fFromYear(y) - f0) / (cp[cp.length - 1][1] - f0); }
  yearFromPos(p: number) {
    const cp = this.CP, f0 = cp[0][1];
    const f = f0 + Math.max(0, Math.min(1, p)) * (cp[cp.length - 1][1] - f0);
    if (f <= cp[0][1]) return cp[0][0];
    if (f >= cp[cp.length - 1][1]) return cp[cp.length - 1][0];
    for (let i = 0; i < cp.length - 1; i++) { if (f >= cp[i][1] && f <= cp[i + 1][1]) { const t = (f - cp[i][1]) / (cp[i + 1][1] - cp[i][1]); return Math.round(cp[i][0] + t * (cp[i + 1][0] - cp[i][0])); } }
    return cp[cp.length - 1][0];
  }
  fmtYear(y: number) { return y < 0 ? (-y) + ' BCE' : (y < 1000 ? y + ' CE' : '' + y); }

  rgba(fam: string, a: number) { return 'rgba(' + this.FAM[fam].rgb + ',' + a + ')'; }
  hex(fam: string) { return this.FAM[fam].color; }
  spfy(q: string) { return 'https://open.spotify.com/search/' + encodeURIComponent(q); }
  musicHref(q: string) { const v = this.state.svc; return v === 'apple' ? 'https://music.apple.com/search?term=' + encodeURIComponent(q) : v === 'bandcamp' ? 'https://bandcamp.com/search?q=' + encodeURIComponent(q) : v === 'youtube' ? 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q) : this.spfy(q); }
  setSvc(k: string) { try { localStorage.setItem('la-svc', k); } catch { /* ignore */ } this.setState({ svc: k }); }
  /** Desktop Spotify: try the native app first, fall back to the web player if nothing took focus within ~1.3s. */
  goLink(q: string) {
    return (e: React.MouseEvent) => {
      if (this.state.svc !== 'spotify' || this.state.isMobile) return;
      e.preventDefault(); e.stopPropagation();
      const web = this.spfy(q); let done = false;
      const timer = setTimeout(() => { cleanup(); window.open(web, '_blank', 'noopener'); }, 1300);
      function cleanup() { if (done) return; done = true; clearTimeout(timer); window.removeEventListener('blur', onAway); document.removeEventListener('visibilitychange', onVis); }
      function onAway() { cleanup(); }
      function onVis() { if (document.hidden) cleanup(); }
      window.addEventListener('blur', onAway);
      document.addEventListener('visibilitychange', onVis);
      try { window.location.href = 'spotify:search:' + encodeURIComponent(q); } catch { cleanup(); window.open(web, '_blank', 'noopener'); }
    };
  }
  dashArr(rel: Rel): number[] { return rel === 'origin' ? [] : rel === 'stylistic' ? [9, 7] : rel === 'production' ? [2, 6] : rel === 'scene' ? [1, 8] : rel === 'revival' ? [12, 5, 2, 6] : [14, 5]; }
  baseR(role: Role) { return role === 'foundational' ? 30 : role === 'hybrid' ? 25 : role === 'revival' ? 23 : role === 'rising' ? 24 : 23; }
  nodeR(g: Genre) { return this.baseR(g.role) + Math.min(9, ((this.outDeg[g.id] || 0) + (this.inDeg[g.id] || 0)) * 0.9); }

  // ── view transform ───────────────────────────────────────────────────────
  /** Reduced-cost drawing while a gesture is live. `heavy` (pinch) also strips node glows, which forces a
   *  re-raster of the node layer, so plain pans leave the DOM alone and only simplify the canvas edges. */
  private _setPerf(on: boolean, heavy = false) {
    if (this._perfOn !== on) this._edgesDirty = true;
    this._perfOn = on;
    const r = this.rootRef.current;
    if (r) { if (on && heavy) r.classList.add('gx-perf'); else if (!on) r.classList.remove('gx-perf'); }
    this.requestDraw();
  }
  private _stopGlide() { if (this._glide) { cancelAnimationFrame(this._glide); this._glide = null; this._setPerf(false); } }
  private _startGlide() {
    const v = this._vel || { x: 0, y: 0 };
    const speed = Math.hypot(v.x, v.y);
    if (speed < 0.08) return; // not a flick, just a slow release
    let vx = Math.max(-3.2, Math.min(3.2, v.x)), vy = Math.max(-3.2, Math.min(3.2, v.y));
    let prev = performance.now();
    const step = (now: number) => {
      const dt = Math.min(34, now - prev); prev = now;
      const decay = Math.pow(0.9955, dt * 2);
      vx *= decay; vy *= decay;
      this.view.x += vx * dt; this.view.y += vy * dt;
      this.applyTransform(false);
      if (Math.hypot(vx, vy) > 0.02) { this._glide = requestAnimationFrame(step); } else { this._glide = null; this._setPerf(false); }
    };
    this._glide = requestAnimationFrame(step);
  }
  /** Set the zoom tier for the current view. */
  private _lodT: ReturnType<typeof setTimeout> | null = null;
  private setLod(animated: boolean) {
    const w = this.worldRef.current; if (!w) return;
    if (this._lodT) { clearTimeout(this._lodT); this._lodT = null; }
    const lod = lodFor(this.view.k), cur = w.dataset.lod;
    if (cur === String(lod)) return;
    // A long animated zoom out (the fit button from close in) would flash the far tier's names several times too large
    // if it switched at once, so it switches once the move is most of the way there. One tier is switched at once.
    if (animated && cur != null && lod < +cur - 1) { this._lodT = setTimeout(() => { this._lodT = null; this.setLod(false); }, 340); return; }
    w.dataset.lod = String(lod);
  }
  applyTransform(animated: boolean) {
    const w = this.worldRef.current; if (!w) return;
    w.style.transition = animated ? 'transform .7s cubic-bezier(.22,.61,.36,1)' : 'none';
    w.style.transform = 'translate(' + this.view.x + 'px,' + this.view.y + 'px) scale(' + this.view.k + ')';
    this.setLod(animated);
    // The edge canvas follows the world's *rendered* transform, so during an animated move it keeps redrawing until the CSS transition ends.
    if (animated) this._animUntil = performance.now() + 760;
    this.requestDraw();
  }

  // ── edge canvas ──────────────────────────────────────────────────────────
  // Edges are drawn on a viewport-sized canvas instead of as SVG inside the pannable layer. Panning then moves a
  // layer that only holds the nodes (a compositor-only operation on iOS) while the ~700 curves are redrawn per frame
  // at screen resolution with viewport culling, which is far cheaper than WebKit re-rasterising dashed SVG tiles.
  requestDraw() { if (this._drawReq == null) this._drawReq = requestAnimationFrame(this.drawEdges); }
  private _renderedView(): { x: number; y: number; k: number } {
    const w = this.worldRef.current;
    if (w && this._animUntil > performance.now()) {
      const m = getComputedStyle(w).transform;
      if (m && m.startsWith('matrix(')) { const v = m.slice(7, -1).split(',').map(parseFloat); return { k: v[0], x: v[4], y: v[5] }; }
    }
    return this.view;
  }
  // Offscreen cache: the edges are rendered once into a bitmap that extends half a viewport beyond every side, then
  // blitted while panning (and scaled while pinching / during animated moves). It is re-rendered only when the
  // picture changes (targets dirty, opacity animation), the zoom settles at a new level, or the pan leaves the margin.
  private _off: { c: HTMLCanvasElement; x: number; y: number; k: number; w: number; h: number } | null = null;
  private _edgesDirty = true;
  private _opAnim = false;
  drawEdges = () => {
    this._drawReq = null;
    const c = this.canvasRef.current, vp = this.viewportRef.current; if (!c || !vp || !this._ready) return;
    const r = vp.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; c.style.width = r.width + 'px'; c.style.height = r.height + 'px'; this._edgesDirty = true; }
    const ctx = c.getContext('2d'); if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, r.width, r.height);
    const view = this._renderedView();
    this.syncRuler(view);
    const animating = this._animUntil > performance.now(), transient = animating || !!this._pinch;
    const off = this._off;
    if (!this._edgesDirty && !this._opAnim && off) {
      const dx = view.x - off.x, dy = view.y - off.y;
      const covers = off.k === view.k && dx <= 0 && dy <= 0 && dx + off.w >= r.width && dy + off.h >= r.height;
      if (covers) { ctx.drawImage(off.c, dx, dy, off.w, off.h); if (animating) this.requestDraw(); return; }
      if (transient) { const f = view.k / off.k; ctx.drawImage(off.c, view.x - off.x * f, view.y - off.y * f, off.w * f, off.h * f); this.requestDraw(); return; }
    }
    // (re)render the offscreen bitmap around the current view
    const mX = Math.round(r.width * 0.5), mY = Math.round(r.height * 0.5);
    const ow = r.width + 2 * mX, oh = r.height + 2 * mY;
    const oc = off ? off.c : document.createElement('canvas');
    if (oc.width !== Math.round(ow * dpr) || oc.height !== Math.round(oh * dpr)) { oc.width = Math.round(ow * dpr); oc.height = Math.round(oh * dpr); }
    const o = { c: oc, x: view.x + mX, y: view.y + mY, k: view.k, w: ow, h: oh };
    this._off = o;
    const octx = oc.getContext('2d'); if (!octx) return;
    octx.setTransform(dpr, 0, 0, dpr, 0, 0); octx.clearRect(0, 0, ow, oh);
    const { x: vx, y: vy, k } = o;
    const perf = this._perfOn, fontPx = Math.max(10.5, 12.5 * k), showLabels = !perf; // captions never drop below a readable size
    let more = false;
    const E = this.EDGES, T = this._edgeTarget, C = this._edgeCur, S = this._edgeStyle;
    octx.lineCap = 'round';
    if (showLabels) { octx.font = '600 ' + fontPx + 'px ' + UI; octx.textAlign = 'center'; }
    let lastDash: number[] | null = null;
    const restFade = k <= 0.2 ? 1 : k >= 0.8 ? 0.5 : 1 - 0.5 * (k - 0.2) / 0.6;
    const labels: { e: GEdge; a: number; pri: number }[] = [];
    for (let i = 0; i < E.length; i++) {
      let cur = C[i]; const tgt = T[i];
      if (cur !== tgt) { if (Math.abs(cur - tgt) < 0.006) cur = tgt; else { cur += (tgt - cur) * 0.2; more = true; } C[i] = cur; }
      if (cur <= 0.004) continue;
      const e = E[i], bb = e._bb;
      if (bb[2] * k + vx < -24 || bb[0] * k + vx > ow + 24 || bb[3] * k + vy < -24 || bb[1] * k + vy > oh + 24) continue;
      const st = S[i], p = e._p;
      // A trunk at rest is a guide, not a statement: far out it is what makes the lineage readable, close in it thins
      // and fades so the discs and names are not sitting on a mat of cables. A lit edge keeps its full weight.
      const resting = tgt === REST_TRUNK;
      octx.globalAlpha = resting ? cur * restFade : cur; octx.strokeStyle = e._color;
      octx.lineWidth = resting ? Math.min(Math.max(st.w * k, 1.1), 1.7) : Math.max(st.w * k, tgt >= 0.3 ? 1.1 : 0.5);
      // dashes are the expensive part of stroking: drop them in perf mode and when the pattern is sub-pixel anyway
      const dash = (perf || (e._dash.length && (e._dash[0] + e._dash[1]) * k < 3)) ? [] : e._dash;
      if (dash !== lastDash) { octx.setLineDash(dash.length ? dash.map((v) => v * k) : []); lastDash = dash; }
      octx.beginPath(); octx.moveTo(p[0] * k + vx, p[1] * k + vy); octx.bezierCurveTo(p[2] * k + vx, p[3] * k + vy, p[4] * k + vx, p[5] * k + vy, p[6] * k + vx, p[7] * k + vy); octx.stroke();
      if (showLabels && st.lop > 0 && tgt > 0) labels.push({ e, a: st.lop * Math.min(1, cur / tgt), pri: (e._i === this.state.selectedEdgeId ? 10 : 0) + e.strength });
    }
    if (labels.length) this.placeEdgeLabels(octx, labels, vx, vy, k, fontPx);
    octx.globalAlpha = 1;
    this._edgesDirty = false; this._opAnim = more;
    ctx.drawImage(oc, -mX, -mY, ow, oh);
    if (more || animating) this.requestDraw();
  };
  /** The time ruler is pinned to the top of the viewport and follows the map's rendered x transform: one translate
   *  per frame while panning, and tick positions and label culling only when the zoom changes. */
  private _rulerOn: boolean[] = [];
  syncRuler(view: { x: number; k: number }) {
    const el = this.rulerRef.current; if (!el) return;
    el.style.transform = 'translate3d(' + view.x + 'px,0,0)';
    if (view.k === this._rulerK) return;
    this._rulerK = view.k;
    const ticks = Array.prototype.slice.call(el.children) as HTMLElement[];
    const xs = RULER_YEARS.map((y) => this.xFromYear(y) * view.k);
    const gap = this.state.isMobile ? 40 : 50, shown: number[] = [];
    RULER_YEARS.map((y, i) => i).sort((a, b) => rulerPri(RULER_YEARS[a]) - rulerPri(RULER_YEARS[b])).forEach((i) => { if (shown.every((j) => Math.abs(xs[i] - xs[j]) >= gap)) shown.push(i); });
    // Each tick is its own small layer moved by transform, so a zoom step repositions the ruler on the compositor
    // without laying out or repainting anything; a label is only touched when it appears or disappears.
    ticks.forEach((t, i) => {
      t.style.transform = 'translate3d(' + xs[i] + 'px,0,0)';
      const on = shown.indexOf(i) >= 0;
      if (this._rulerOn[i] !== on) { this._rulerOn[i] = on; (t.firstChild as HTMLElement).style.visibility = on ? 'visible' : 'hidden'; }
    });
  }
  /** Edge labels are placed strongest-first and skipped when they would overlap a genre disc, a genre name or a label
   *  already placed, so a hub with fifteen lit relationships does not print fifteen overlapping captions. The relation
   *  is always still readable in the side panel and by tapping the line. */
  private placeEdgeLabels(ctx: CanvasRenderingContext2D, labels: { e: GEdge; a: number; pri: number }[], vx: number, vy: number, k: number, fontPx: number) {
    type Rect = [number, number, number, number];
    const hit = (a: Rect, b: Rect) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
    const obstacles: Rect[] = [];
    const year = this.state.year, lit = this._litHover || this._litRender;
    const ls = LOD_S[lodFor(k)], yearH = ls <= LOD_YEAR_MAX_S ? 14 : 0; // names are drawn at the zoom tier's scale
    this.GENRES.forEach((g) => {
      if (!g._root && g.year > year) return;
      if (lit && !lit.has(g.id)) return; // dimmed background nodes do not block captions
      // The node container (disc + 8px gap + name/year block) is centred on (g.x, g.y), so the disc sits above the
      // anchor and the text block below it; mirror that geometry here.
      const r0 = this.nodeR(g), lines = Math.ceil((g.name.length * 7.2) / (2 * r0 + 150)), lh = 14 * lines + 14;
      const r = r0 * k, x = g.x * k + vx, cy = (g.y - (8 + lh) / 2) * k + vy;
      const lw = Math.min(g.name.length * 7.2 + 14, 2 * r0 + 150) * k;
      obstacles.push([x - r - 2, cy - r - 2, x + r + 2, cy + r + 2]);                                   // disc
      obstacles.push([x - lw * ls / 2, cy + r + 6 * k, x + lw * ls / 2, cy + r + (8 + (14 * lines + yearH) * ls + 4) * k]); // name + year
    });
    labels.sort((p, q) => q.pri - p.pri);
    const placed: Rect[] = [];
    const h = fontPx * 1.15, pad = 3;
    ctx.setLineDash([]);
    for (const L of labels) {
      const text = REL_LABEL[L.e.rel];
      const w = ctx.measureText(text).width;
      const cx = L.e._mx * k + vx, cy = L.e._my * k + vy;
      const rect: Rect = [cx - w / 2 - pad, cy - h + pad, cx + w / 2 + pad, cy + pad];
      if (obstacles.some((o) => hit(o, rect)) || placed.some((o) => hit(o, rect))) continue;
      placed.push(rect);
      ctx.globalAlpha = L.a; ctx.fillStyle = L.e._color;
      ctx.fillText(text, cx, cy);
    }
  }
  /** Nearest visible edge within ~10 screen px of a tap, or null. Replaces the SVG hit paths. */
  hitEdge(clientX: number, clientY: number): string | null {
    const vp = this.viewportRef.current; if (!vp) return null;
    const r = vp.getBoundingClientRect(); const { x: vx, y: vy, k } = this.view;
    const wx = (clientX - r.left - vx) / k, wy = (clientY - r.top - vy) / k, th = 10 / k;
    // While something is highlighted, only the lit edges are tappable so a background tap still closes the panel;
    // in the neutral view every resting edge can be tapped to inspect it.
    const s = this.state, busy = !!(panelOpen(s) || s.focusFam || s.bridgeMode || s.mode === 'journey');
    const minOp = busy ? 0.3 : 0.06;
    let best: string | null = null, bestD = th;
    this.EDGES.forEach((e, i) => {
      if (this._edgeTarget[i] < minOp) return;
      const bb = e._bb; if (wx < bb[0] - th || wx > bb[2] + th || wy < bb[1] - th || wy > bb[3] + th) return;
      const p = e._p; let px = p[0], py = p[1];
      for (let s = 1; s <= 32; s++) {
        const t = s / 32, u = 1 - t;
        const x = u * u * u * p[0] + 3 * u * u * t * p[2] + 3 * u * t * t * p[4] + t * t * t * p[6];
        const y = u * u * u * p[1] + 3 * u * u * t * p[3] + 3 * u * t * t * p[5] + t * t * t * p[7];
        // distance from (wx,wy) to segment (px,py)-(x,y)
        const dx = x - px, dy = y - py, L2 = dx * dx + dy * dy || 1;
        const tt = Math.max(0, Math.min(1, ((wx - px) * dx + (wy - py) * dy) / L2));
        const d = Math.hypot(wx - (px + tt * dx), wy - (py + tt * dy));
        if (d < bestD) { bestD = d; best = e._i; }
        px = x; py = y;
      }
    });
    return best;
  }
  /** Recompute each edge's target opacity, width and label opacity from state (+ an optional hovered node). */
  edgeTargets(hoverId: string | null) {
    this._edgesDirty = true;
    const s = this.state, year = s.year;
    const inJourney = s.mode === 'journey' && !!s.activeJourney;
    const active = s.selectedNodeId || (s.selectedEdgeId || s.gearId || s.bridgeMode || s.focusFam || s.playing || inJourney ? null : hoverId);
    const famOnly = !inJourney && !s.bridgeMode && !active && s.focusFam;
    const famRank: Record<string, number> = {}; let famStep = 0, famElapsed = 0;
    if (famOnly) {
      const intra = this.EDGES.filter((e) => { const a = this.byId[e.from], b = this.byId[e.to]; return a.fam === s.focusFam && b.fam === s.focusFam && a.year <= year && b.year <= year && this.backbone[e._i]; });
      intra.sort((x, y) => Math.max(this.byId[x.from].year, this.byId[x.to].year) - Math.max(this.byId[y.from].year, this.byId[y.to].year));
      intra.forEach((e, i) => { famRank[e._i] = i; });
      famStep = Math.min(220, 3200 / Math.max(1, intra.length));
      famElapsed = Date.now() - (this._focusT || 0);
    }
    this.EDGES.forEach((e, i) => {
      const a = this.byId[e.from], b = this.byId[e.to];
      const vis = (a._root || a.year <= year) && (b._root || b.year <= year);
      let act = false, side = false;
      if (inJourney) act = this.jEdge(e);
      else if (s.bridgeMode) act = (e.rel === 'bridge');
      else if (active) act = (e.from === active || e.to === active);
      else if (s.focusFam) { act = (e._i in famRank); side = !act && (a.fam === s.focusFam || b.fam === s.focusFam); }
      if (active && s.focusFam && !act && (a.fam === s.focusFam && b.fam === s.focusFam)) side = true;
      const anyMode = inJourney || s.bridgeMode || active || s.focusFam || s.gearId;
      const dim = anyMode ? !act : false;
      const selE = e._i === s.selectedEdgeId, hot = act || selE;
      let op = !vis ? 0 : (side ? ((a.fam === b.fam) ? 0.16 : 0.07) : (dim ? 0.04 : (hot ? 0.95 : (this.trunk[e._i] ? REST_TRUNK : (e.rel === 'bridge' ? 0.12 : 0.07)))));
      const lop = !vis ? 0 : ((hot && !famOnly) || selE ? 0.92 : (ALWAYS_LABELS && !dim ? 0.38 : 0));
      if (famOnly && act && famElapsed < famRank[e._i] * famStep) { op = vis ? 0.04 : 0; }
      this._edgeTarget[i] = op;
      this._edgeStyle[i].w = (1 + e.strength * 2.7) + (e.rel === 'bridge' ? 0.6 : 0) + (hot ? 1.2 : 0);
      this._edgeStyle[i].lop = lop;
    });
  }

  /** Desktop landing view: the recorded era at a readable zoom, starting on the Soul and Rock rows. Phones keep the
   *  whole-map fit (their own layout pass is pending). The ⤢ button still shows the full overview. */
  homeView(animated: boolean) {
    const vp = this.viewportRef.current; if (!vp || !this.GENRES.length) return;
    if (this.state.isMobile) { this.fitView(animated); return; }
    const r = vp.getBoundingClientRect();
    let x1 = -Infinity, yMin = Infinity; this.GENRES.forEach((g) => { if (!g._root) { x1 = Math.max(x1, g.x); yMin = Math.min(yMin, g.y); } });
    // The frame runs to the newest genre or a little past the present, whichever is further: genres used to be
    // drawn up to a decade late, which is what set this zoom, and the landing should not change with where they sit.
    // Nor with the year turning: the frame ends where it did when the map ended at 2026.
    const x0 = this.xFromYear(1896) - 60; x1 = Math.max(x1, this.xFromYear(2026) + 100) + 110;
    const k = Math.max(0.42, Math.min(0.9, (r.width - 64) / (x1 - x0)));
    // from the top of the first row (or from the highest genre, should one ever be authored above that)
    const topY = Math.min(this.FAM[this.famOrder[0]].y - 240, yMin - 50);
    const vx = (r.width - (x1 - x0) * k) / 2 - x0 * k;
    // 20px under the ruler's rule, which stands lower where a status bar pushes the header down (an iPad: --hd)
    this.view = { x: vx, y: Math.max(128, this.clearances(r).top + 20) - topY * k, k };
    this.applyTransform(animated);
  }

  /** The smallest zoom: 0.16, or less where the whole-map fit needs less (a phone, a short window). Set in fitView. */
  kMin = 0.16;
  private _insetProbe: HTMLElement | null = null;
  private _tall = false;
  /** A sheet, a journey card or the open legend stands on a phone's screen: the map is framed for that (or the fit
   *  would be worked out around it), and the whole-map settle keeps out of it. */
  private overlayUp(s: State) { return !!(panelOpen(s) || (s.mode === 'journey' && s.activeJourney) || s.legendOpen); }
  /** Zoomed all the way out on a phone is the whole map, so after a pinch, a drag, the minus button or closing a
   *  sheet it comes to rest where the fit frames it, not wherever the gesture left it (hard under the ruler, behind
   *  the controls). The fit is worked out afresh each time: what fitView last left behind was computed under
   *  whatever stood on screen then. Not on desktop, not while a sheet, a journey card or the open legend is up, not
   *  while a family is focused (the map is framed on that family, and the whole-map fit would put it under the
   *  "Focused" chip), and not on a screen too short for the whole map, where the rest of it is a pan away. */
  private settleOut(redraw = false) {
    if (!this.state.isMobile || this.overlayUp(this.state)) return false;
    const f = this.fitCalc(); if (!f) return false;
    this.kMin = Math.min(0.16, f.k); // the floor a fit left behind while something stood on screen may be too high or too low
    if (this.state.focusFam || !f.whole || this.view.k > f.k * 1.01) return false;
    this._stopGlide();
    // `redraw`: the caller has changed the view without drawing it (the minus button), so the move must be made
    // even when the view already reads as the fit
    if (redraw || Math.abs(this.view.k - f.k) > 1e-4 || Math.abs(this.view.x - f.x) > 0.5 || Math.abs(this.view.y - f.y) > 0.5) this.fitView(true);
    return true; // also when it is already there: the caller must not glide it away
  }
  /** A drag or pinch that starts while an animated move is still running takes hold of the map where it is drawn,
   *  not where the move was heading (which made it jump). */
  private grab() {
    if (this._animUntil <= performance.now()) return;
    const v = this._renderedView(); this.view = { x: v.x, y: v.y, k: v.k }; this._animUntil = 0; this.applyTransform(false);
  }
  /** An iPhone home-screen app with a translucent status bar is laid out short: the page ends above the bottom of
   *  the screen by exactly the height of the top inset and the strip below stays empty (the owner's phone: an 812pt
   *  page on an 874pt screen with a 62pt inset), which leaves the map no room. Only where exactly that is measured
   *  is the page made as tall as the screen, and it is kept that way only if the engine then counts the bottom of
   *  the screen as part of the page (it does on the owner's phone, as of 2026-12-02). Where it does not, the page
   *  stays short: its bottom edge is then the top inset's height above the screen's, well clear of the home
   *  indicator, so the room the phone rules keep for the indicator (--sb, the bottom inset) is given back to the
   *  map and the controls stand lower. Everywhere
   *  else (Safari, Android, desktop, an iOS that lays it out right) this does nothing. It cannot be reproduced off
   *  the phone: a change here needs the owner to try it. */
  private syncAppHeight() {
    const root = this.rootRef.current; if (!root) return;
    const html = document.documentElement;
    const clear = () => { root.style.removeProperty('height'); html.style.removeProperty('min-height'); this._tall = false; };
    clear(); root.style.removeProperty('--sb');
    if ((navigator as any).standalone !== true || window.innerHeight <= window.innerWidth) return;
    if (!this._insetProbe) {
      const d = this._insetProbe = document.createElement('div');
      d.style.cssText = 'position:fixed;left:0;top:0;width:0;height:env(safe-area-inset-top,0px);visibility:hidden;pointer-events:none;';
      document.body.appendChild(d);
    }
    const full = window.screen.height, inset = this._insetProbe.offsetHeight, short = full - root.getBoundingClientRect().height;
    if (inset < 1 || Math.abs(short - inset) > 2) return;
    html.style.setProperty('min-height', full + 'px'); root.style.setProperty('height', full + 'px', 'important');
    const el = document.elementFromPoint(window.innerWidth / 2, full - 3);
    if (el && root.contains(el)) { this._tall = true; return; }
    clear();
    root.style.setProperty('--sb', 'max(0px, calc(env(safe-area-inset-bottom, 0px) - ' + Math.round(short) + 'px))');
  }
  /** If the engine's own page height stayed short after all, the taller document could scroll under the fixed
   *  root: put it back. */
  private _onScroll = () => { if (this._tall && (window.scrollY || document.documentElement.scrollTop)) window.scrollTo(0, 0); };
  /** How far the header band (to the ruler's rule) and the bottom overlays (slider, journey card, sheet, and on a
   *  phone the legend that stands on the slider) reach into the viewport. */
  private clearances(r: DOMRect, withLegend = false) {
    const root: ParentNode = this.rootRef.current || document;
    const ruler = root.querySelector('.gx-ruler');
    let top = ruler ? ruler.getBoundingClientRect().bottom - r.top : 110, bottom = 0;
    root.querySelectorAll('.gx-slider,.gx-journey' + (withLegend ? ',.gx-panel,.gx-legend' : '')).forEach((el) => {
      const b = el.getBoundingClientRect(); if (b.height < 4 || b.top < r.top + r.height * 0.35 || getComputedStyle(el).display === 'none') return;
      bottom = Math.max(bottom, r.bottom - b.top);
    });
    return { top, bottom };
  }
  /** The whole-map fit for what stands on screen now; `whole` is false where the screen is too short to hold it. */
  private fitCalc() {
    const vp = this.viewportRef.current; if (!vp || !this.GENRES.length) return null;
    const r = vp.getBoundingClientRect();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    this.GENRES.forEach((g) => { x0 = Math.min(x0, g.x); y0 = Math.min(y0, g.y); x1 = Math.max(x1, g.x); y1 = Math.max(y1, g.y); });
    // The whole map, centred in the room between the ruler and whatever stands at the bottom. A phone is narrower
    // than the map at the usual smallest zoom, so there the fit sets the smallest zoom itself: edge to edge where the
    // width is what binds (a phone without a notch), smaller than that where the height is (a notch and the
    // home-screen app leave the owner's phone about 460pt between the ruler and the controls).
    const mob = this.state.isMobile, c = this.clearances(r, mob), top = c.top + (mob ? 6 : 14), bottom = c.bottom + 12;
    // on a phone the left edge is where the antecedents' names end at the farthest tier (they are wider than the stem)
    x0 = this.LBX - (mob ? 60 : 24); x1 = mob ? this.WW - 8 : x1 + 150; y0 -= 150; y1 += 130;
    const cw = x1 - x0, ch = y1 - y0, ah = Math.max(120, r.height - top - bottom);
    // Never below 0.105 on a wide screen: under that, names and lane labels drop below 10px. A phone may go to 0.085,
    // because showing the whole map matters more there than the last point of type size: at 0.105 the owner's phone
    // had the whole last row behind the bottom controls (2026-12-03), and at 0.09 names are about 8.3px and lane
    // labels 9px (9.7px and 10.5px at 0.105). On a screen too short even for that the map runs past the bottom
    // controls rather than under the
    // header, and the rest is a pan away.
    const k = Math.max(mob ? 0.085 : 0.105, Math.min(0.7, (r.width - (mob ? 12 : 60)) / cw, ah / ch));
    // whole: short at most by the blank margin under the lowest disc
    return { x: (r.width - cw * k) / 2 - x0 * k, y: top + Math.max(0, (ah - ch * k) / 2) - y0 * k, k, whole: ch * k - ah <= 130 * k + 1 };
  }
  fitView(animated: boolean) {
    const f = this.fitCalc(); if (!f) return;
    this.kMin = Math.min(0.16, f.k);
    this.view = { x: f.x, y: f.y, k: f.k };
    this.applyTransform(animated);
  }

  // Fit a set of nodes into the viewport area not covered by overlays (header, legend, panel, slider).
  fitNodes(list: { x: number; y: number; id?: string }[], opts: { minK?: number; maxK?: number; box?: number[]; cur?: string } = {}) {
    const f = this.frameOf(list, opts); if (!f) return false;
    this.view = { x: f.x, y: f.y, k: f.k }; this.applyTransform(true);
    return true;
  }
  /** The view fitNodes would move to, without moving. `box` is a rectangle of the map ([x0, y0, x1, y1]) that has
   *  to be in the frame as well, taken as it is (the nodes get room for their names added). `room` is the part of
   *  the viewport the frame was fitted into ([left, top, right, bottom]): what the header and the overlays leave.
   *  `cur` is the genre a journey has reached. The frame is then fitted around the names at the size they are drawn
   *  at (see nodeExt; the fixed room below is in map units, a third of a name's width at a phone's zoom, which left
   *  names off the side of the screen and under the zoom buttons), and that genre is kept in the room whatever else
   *  has to give: three steps rows apart can be more than the smallest zoom holds above a journey card. */
  private frameOf(list: { x: number; y: number; id?: string }[], opts: { minK?: number; maxK?: number; box?: number[]; cur?: string; floor?: number; names?: Record<string, { dx: number; dy: number }>[] } = {}) {
    const vp = this.viewportRef.current; if (!vp || !list || !list.length) return null;
    const r = vp.getBoundingClientRect(); const mob = this.state.isMobile;
    let top = Math.max(mob ? 112 : 116, this.clearances(r).top + 10), bottom = 40, left = mob ? 16 : 32, right = mob ? 16 : 32; const pad = 20;
    const root: ParentNode = this.rootRef.current || document;
    const els = Array.prototype.slice.call(root.querySelectorAll('[data-ui]')) as HTMLElement[];
    // the panel first: it is the largest, and what is left beside it decides which side of the other overlays is free
    els.sort((a, b) => +b.classList.contains('gx-panel') - +a.classList.contains('gx-panel'));
    els.forEach((el) => {
      if (el.parentElement && el.parentElement.closest('[data-ui]')) return;
      const b = el.getBoundingClientRect(); if (b.width < 4 || b.height < 4) return;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || +cs.opacity === 0) return;
      if (b.right <= r.left || b.left >= r.right || b.bottom <= r.top || b.top >= r.bottom) return;
      const c = [
        { s: 'left', v: b.right - r.left + pad },
        { s: 'right', v: r.right - b.left + pad },
        { s: 'top', v: b.bottom - r.top + pad },
        { s: 'bottom', v: r.bottom - b.top + pad },
      ].map((o) => {
        let L = left, R = right, T = top, B = bottom;
        if (o.s === 'left') L = Math.max(L, o.v); if (o.s === 'right') R = Math.max(R, o.v); if (o.s === 'top') T = Math.max(T, o.v); if (o.s === 'bottom') B = Math.max(B, o.v);
        return { ...o, area: Math.max(0, r.width - L - R) * Math.max(0, r.height - T - B) };
      }).sort((a, b2) => b2.area - a.area)[0];
      if (c.s === 'left') left = Math.max(left, c.v); else if (c.s === 'right') right = Math.max(right, c.v); else if (c.s === 'top') top = Math.max(top, c.v); else bottom = Math.max(bottom, c.v);
    });
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    list.forEach((g) => { const rr = 'id' in g && g.id ? this.nodeR(this.byId[g.id]) : 30; x0 = Math.min(x0, g.x - rr - 60); x1 = Math.max(x1, g.x + rr + 60); y0 = Math.min(y0, g.y - rr - 20); y1 = Math.max(y1, g.y + rr + 56); });
    if (opts.box) { x0 = Math.min(x0, opts.box[0]); y0 = Math.min(y0, opts.box[1]); x1 = Math.max(x1, opts.box[2]); y1 = Math.max(y1, opts.box[3]); }
    const aw = Math.max(80, r.width - left - right), ah = Math.max(80, r.height - top - bottom);
    if (opts.cur) {
      const span = (q: number) => { // the screen box of the discs and names at zoom q, before the pan
        let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
        list.forEach((g) => { const e = this.nodeExt(this.byId[g.id!], q, opts.names); a = Math.min(a, (g.x - e[0]) * q); b = Math.min(b, (g.y - e[1]) * q); c = Math.max(c, (g.x + e[2]) * q); d = Math.max(d, (g.y + e[3]) * q); });
        return [a, b, c, d];
      };
      // The largest zoom that holds them. Stepped down, not solved: a name's share of the frame jumps at every tier.
      const lo = Math.max(opts.floor || this.kMin, opts.minK || 0);
      let q = Math.max(lo, Math.min(this.KMAX, opts.maxK || 1.1)), e = span(q);
      while ((e[2] - e[0] > aw || e[3] - e[1] > ah) && q > lo) { q = Math.max(lo, q * 0.97); e = span(q); }
      if (opts.minK && (e[2] - e[0] > aw || e[3] - e[1] > ah)) return null;
      let x = left + aw / 2 - (e[0] + e[2]) / 2, y = top + ah / 2 - (e[1] + e[3]) / 2;
      const g = this.byId[opts.cur], c = this.nodeExt(g, q, opts.names);
      x -= Math.max(0, x + (g.x + c[2]) * q - (r.width - right)); x += Math.max(0, left - x - (g.x - c[0]) * q);
      y -= Math.max(0, y + (g.y + c[3]) * q - (r.height - bottom)); y += Math.max(0, top - y - (g.y - c[1]) * q); // the disc before the name
      return { x, y, k: q, room: [left, top, r.width - right, r.height - bottom] };
    }
    let k = Math.min(aw / (x1 - x0), ah / (y1 - y0));
    if (opts.minK && k < opts.minK) return null;
    k = Math.max(this.kMin, Math.min(this.KMAX, opts.maxK || 1.1, k));
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    return { x: left + aw / 2 - cx * k, y: top + ah / 2 - cy * k, k, room: [left, top, r.width - right, r.height - bottom] };
  }
  /** How far a genre's disc and name reach from its centre at zoom k, in map units: [left, up, right, down]. A name
   *  keeps its size on screen (LOD_S), so in map units it grows as the map shrinks. The geometry is computeLod's.
   *  `names` holds the names gearNames has moved. */
  private nodeExt(g: GNode, k: number, names?: Record<string, { dx: number; dy: number }>[]) {
    const r = this.nodeR(g), n = this.nameBox[g.id], s = LOD_S[lodFor(k)], m = names && names[lodFor(k)][g.id];
    const hw = Math.max(r, (n.w / 2 + 4) * s), up = (2 * r + 8 + n.h + 15) / 2;
    const y = 2 * r + 8 - up, h = (n.h + (s <= LOD_YEAR_MAX_S ? 15 : 0) + 3) * s;
    if (m) return [Math.max(r, hw - m.dx), Math.max(up, -y - m.dy), Math.max(r, hw + m.dx), Math.max(2 * r - up, y + h + m.dy)]; // a name moved by gearNames
    return [hw, up, hw, y + h];
  }
  fitJourney() {
    const j = this.state.activeJourney; if (!j) return;
    const ids = j.steps.map((x) => x.id), i = this.state.journeyStep, cur = ids[i];
    const all = ids.map((id) => this.byId[id]);
    const minK = this.state.isMobile ? 0.32 : 0.4;
    // On a phone the zoom buttons ride on the card, and the observer that moves them when a step's text makes the
    // card taller or shorter runs after this: put them where they will stand before the room is measured.
    this.writePeek();
    if (i === 0 && this.fitNodes(all, { minK, cur })) return;
    const win = all.slice(0, Math.min(all.length, i + 2));
    if (this.fitNodes(win, { minK, cur })) return;
    this.fitNodes(all.slice(Math.max(0, i - 1), Math.min(all.length, i + 2)), { cur });
  }
  centerOnNode(node: { x: number; y: number }, k: number, panelOpen: boolean, glide = true) {
    const vp = this.viewportRef.current; if (!vp) return;
    const r = vp.getBoundingClientRect();
    const tx = (panelOpen && !this.state.isMobile) ? (r.width - 408) / 2 : r.width / 2;
    const ty = this.state.isMobile ? Math.max(110, (r.height - 230) * 0.45) : r.height * 0.46;
    this.view = { x: tx - node.x * k, y: ty - node.y * k, k };
    this.applyTransform(glide);
  }
  zoom(f: number) {
    const vp = this.viewportRef.current; if (!vp) return;
    const r = vp.getBoundingClientRect(); const mx = r.width / 2, my = r.height / 2;
    const wx = (mx - this.view.x) / this.view.k, wy = (my - this.view.y) / this.view.k;
    const nk = Math.min(this.KMAX, Math.max(this.kMin, this.view.k * f));
    this.view = { x: mx - wx * nk, y: my - wy * nk, k: nk };
    if (f < 1 && this.settleOut(true)) return;
    this.applyTransform(true);
  }

  // ── hover (imperative) ───────────────────────────────────────────────────
  // Hover highlighting is applied via direct DOM writes, never through setState: a React re-render of the
  // full map repaints staggered over several frames and reads as a blink. Any real state change clears it.
  setState<K extends keyof State>(u: Pick<State, K> | State | null | ((p: Readonly<State>) => Pick<State, K> | State | null), cb?: () => void) {
    this._clearHoverDim();
    return super.setState(u as any, cb);
  }
  private _hoverEls() {
    const w = this.worldRef.current; if (!w) return null;
    if (!this._hEls || this._hEls.nodes.length !== this.GENRES.length) {
      this._hEls = { nodes: Array.prototype.slice.call(w.querySelectorAll('[data-node]')) };
    }
    return this._hEls;
  }
  private _clearHoverDim() {
    this._hoverId = null;
    if (!this._hoverDimOn) return;
    this._hoverDimOn = false;
    this._litHover = null;
    if (this._hoverEdgeId) { this._hoverEdgeId = null; if (this._ready) { this.edgeTargets(null); this.requestDraw(); } }
    const E = this._hEls; if (!E) return;
    E.nodes.forEach((el) => { el.style.opacity = ''; el.classList.remove('gx-lit'); });
  }
  private _applyHover(id: string | null) {
    const s = this.state;
    // hover dim only in neutral explore mode — selection, journeys, bridge and family focus own the highlight
    if (panelOpen(s) || s.bridgeMode || s.focusFam || s.playing || s.mode === 'journey') { this._clearHoverDim(); return; }
    const E = this._hoverEls(); if (!E) return;
    if (!id) { this._clearHoverDim(); return; }
    const rel = new Set([id]);
    this.EDGES.forEach((e) => { if (e.from === id) rel.add(e.to); if (e.to === id) rel.add(e.from); });
    this._hoverDimOn = true;
    this.GENRES.forEach((g, i) => { const el = E.nodes[i]; if (!el || (!g._root && g.year > s.year)) return; const on = rel.has(g.id); el.style.opacity = on ? '1' : String(DIM_INACTIVE); el.classList.toggle('gx-lit', on); });
    this._hoverEdgeId = id; this._litHover = rel; this.edgeTargets(id); this.requestDraw();
  }
  setHover(id: string | null) {
    if (this.dragging || this.state.playing) return;
    clearTimeout(this._hoverT);
    if (id) {
      if (this._hoverId === id) return;
      if (this._hoverId) { this._hoverId = id; this._applyHover(id); }
      else this._hoverT = setTimeout(() => { if (!this.dragging) { this._hoverId = id; this._applyHover(id); } }, 90);
    } else { this._hoverT = setTimeout(() => { this._clearHoverDim(); }, 250); }
  }

  // ── actions ──────────────────────────────────────────────────────────────
  selectNode(id: string, viaLink: boolean, glide = true) {
    clearInterval(this._t);
    this.setState((p) => {
      let bc = p.breadcrumb.slice();
      if (viaLink) { const i = bc.indexOf(id); bc = i >= 0 ? bc.slice(0, i + 1) : bc.concat([id]); } else bc = [id];
      return { selectedNodeId: id, selectedEdgeId: null, gearId: null, mode: 'explore', activeJourney: null, showPaths: false, showListen: false, breadcrumb: bc, year: Math.max(p.year, this.byId[id].year), playing: false, hoverNodeId: null, bridgeMode: false, focusFam: null, openTrait: null, sheetFull: false, query: '' } as State;
    });
    const node = this.byId[id];
    const k = this.state.isMobile ? Math.max(this.view.k, 0.6) : Math.max(this.view.k, 0.85);
    requestAnimationFrame(() => { this.centerOnNode(node, k, true, glide); });
  }
  selectEdge(i: string) {
    clearInterval(this._t);
    this.setState({ selectedEdgeId: i, selectedNodeId: null, gearId: null, showPaths: false, showListen: false, playing: false, hoverNodeId: null, sheetFull: false });
    const e = this.EDGES.find((x) => x._i === i);
    if (e) { const a = this.byId[e.from], b = this.byId[e.to]; requestAnimationFrame(() => { this.centerOnNode({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, Math.max(this.view.k, 0.8), true); }); }
  }
  /** A genre and a piece of gear each have an address, #/genre/shoegaze and #/gear/jazzmaster, which holds for good: ids
   *  are never reused, and a retired one leads to what took its place (data/ids.json). */
  private readAddress() {
    const m = /^#\/(genre|gear)\/([a-z0-9]+)$/.exec(window.location.hash); if (!m) return null;
    const gear = m[1] === 'gear', out = atlasData.retired[gear ? 'gear' : 'genres'], id = out[m[2]] ?? m[2];
    return (gear ? this.gearById[id] : this.byId[id]) ? { gear, id } : null;
  }
  /** On load the map is put in place at once, not flown there: while the page is still being drawn there may be no frames
   *  to fly in. Whatever was tapped before this ran is left alone (an empty setState lets a pending one land first). */
  private openAddress = () => this.setState(null, () => { const s = this.state; if (panelOpen(s) || s.mode === 'journey' || s.playing) this.writeAddress(); else this.followAddress(false); });
  /** Open what the address names, if it is not open already. */
  private followAddress = (glide = true) => {
    const a = this.readAddress(); if (!a) { this.writeAddress(); return; }
    if (a.gear ? this.state.gearId === a.id : this.state.selectedNodeId === a.id) { this.writeAddress(); return; }
    if (a.gear) this.selectGear(a.id, glide); else this.selectNode(a.id, false, glide);
  };
  /** The address follows what is open. It replaces the entry in the history: Back leaves the atlas, as it always did. */
  private writeAddress() {
    const s = this.state, x = s.gearId ? this.gearById[s.gearId] : s.selectedNodeId ? this.byId[s.selectedNodeId] : null;
    const at = x ? '#/' + (s.gearId ? 'gear/' : 'genre/') + x.id : '';
    document.title = (x ? x.name + ' · ' : '') + 'The Music Genre Lineage Atlas';
    if (window.location.hash === at) return;
    try { window.history.replaceState(null, '', at || window.location.pathname + window.location.search); } catch { /* Safari refuses more than 100 of these in 30 seconds */ }
  }
  /** The other gear of a piece's makers, for its page: per maker, its own family of models first, the rest by kind.
   *  A short list without such a family is one group with no label. */
  private relatives(x: Gear) {
    return x.maker.map((maker) => {
      const all = atlasData.gear.filter((y) => y.id !== x.id && y.maker.includes(maker)), line = all.filter((y) => x.line && y.line === x.line), rest = all.filter((y) => !line.includes(y));
      const groups = [{ label: x.line || '', list: line }, ...GEAR_KINDS.map((k) => ({ label: k as string, list: rest.filter((y) => y.kind === k) }))].filter((g) => g.list.length);
      return { maker, groups: line.length || all.length > 6 ? groups : all.length ? [{ label: '', list: groups.flatMap((g) => g.list) }] : [] };
    }).filter((m) => m.groups.length);
  }
  /** Every genre on a piece of gear's page: those it shaped, then those whose artists often use it. */
  gearGenres(x: Gear) { return [...x.genres, ...(x.used || [])].map((l) => l.id); }
  /** Open a piece of gear: its page in the panel, its genres lit on the map and brought into view. */
  selectGear(id: string, glide = true) {
    const x = this.gearById[id]; if (!x) return;
    clearInterval(this._t);
    const list = this.gearGenres(x).map((id) => this.byId[id]);
    this.setState((p) => ({ gearId: id, selectedNodeId: null, selectedEdgeId: null, mode: 'explore' as const, activeJourney: null, showPaths: false, showListen: false, breadcrumb: [] as string[], year: Math.max(p.year, ...list.map((g) => g.year)), playing: false, hoverNodeId: null, bridgeMode: false, focusFam: null, sheetFull: false, query: '',
      // on a tablet held upright the open legend and the panel leave no room between them for the genres
      legendOpen: p.legendOpen && (p.isMobile || window.innerWidth - 408 >= 600) }), () => {
      // two frames: the sheet has to be laid out before the room it leaves can be measured
      requestAnimationFrame(() => { requestAnimationFrame(() => {
        if (this.state.gearId !== id) return;
        // A few pieces reach from the first row to the last, more than the smallest zoom holds beside the panel or
        // above the sheet: those may go as far out as the whole-map fit may (fitCalc), which then sets it again.
        const f = this.frameOf(list, { maxK: 0.85, cur: list[0].id, floor: this.state.isMobile ? 0.085 : 0.105, names: this.gearNames(x) }); if (!f) return;
        this.kMin = Math.min(this.kMin, f.k); this.view = { x: f.x, y: f.y, k: f.k }; this.applyTransform(glide);
      }); });
    });
  }
  closePanel() { this.setState({ selectedNodeId: null, selectedEdgeId: null, gearId: null, breadcrumb: [], showListen: false, showPaths: false, sheetFull: false }); }
  togglePlay() {
    if (this.state.playing) { clearInterval(this._t); this.setState({ playing: false }); return; }
    this._pos = this.state.year >= this.maxYear ? 0 : this.posFromYear(this.state.year);
    this.setState({ year: this.yearFromPos(this._pos), playing: true, selectedNodeId: null, selectedEdgeId: null, gearId: null });
    this._t = setInterval(() => {
      this._pos += 0.008;
      if (this._pos >= 1) { clearInterval(this._t); this.setState({ year: this.maxYear, playing: false }); return; }
      this.setState({ year: this.yearFromPos(this._pos) });
    }, 110);
  }
  startJourney(id: string) {
    clearInterval(this._t);
    const j = this.JOURNEYS.find((x) => x.id === id) || null;
    this.setState({ mode: 'journey', activeJourney: j, journeyStep: 0, selectedNodeId: null, selectedEdgeId: null, gearId: null, showPaths: false, showListen: false, breadcrumb: [], year: this.maxYear, playing: false, hoverNodeId: null, bridgeMode: false, focusFam: null });
    requestAnimationFrame(() => { requestAnimationFrame(() => { this.fitJourney(); }); });
  }
  journeyGo(delta: number) {
    this.setState((p) => { const ns = Math.max(0, Math.min(p.activeJourney!.steps.length - 1, p.journeyStep + delta)); return { journeyStep: ns } as State; }, () => { requestAnimationFrame(() => { this.fitJourney(); }); });
  }
  exitJourney() { this.setState({ mode: 'explore', activeJourney: null, journeyStep: 0 }, () => { requestAnimationFrame(() => { this.fitView(true); }); }); }
  toggleBridges() { clearInterval(this._t); this.setState((p) => ({ bridgeMode: !p.bridgeMode, focusFam: null, selectedNodeId: null, selectedEdgeId: null, gearId: null, breadcrumb: [] as string[], mode: 'explore' as const, activeJourney: null, showPaths: false, playing: false })); }
  /** A family's focus frames the map on that family. On a phone the frame is kept honest while the view is still
   *  the one the focus made (the user has not moved the map since): when the legend the family was picked in is
   *  put away, the family is framed again for the room that frees (under the open legend the frame is squeezed
   *  into what the legend leaves, usually the smallest zoom pushed to one side); and when the focus is let go of
   *  with nothing else taking over, the map goes back to where it was before the focus. Once the user has moved
   *  the map it is theirs, and neither happens. */
  private _focusFrom: { x: number; y: number; k: number } | null = null;
  private _focusView: { x: number; y: number; k: number } | null = null;
  private frameFocus() {
    const f = this.state.focusFam; if (!f) return;
    const yr = this.state.year, list = this.GENRES.filter((g) => g.fam === f && g.year <= yr);
    // The family's name at the head of its row belongs in the frame too. It stands left of the first genre, and
    // how large it is drawn (and whether it is spelled out) depends on the zoom tier the frame ends in. So: frame
    // the genres; if the name as it is at that zoom is not inside the room the frame was fitted into, frame again
    // with it; and look again, because that can change the tier and with it the name (spelled out at one tier,
    // one word at the next one out, which is the smaller: there the wider frame already holds it).
    const label = (k: number) => {
      const t = lodFor(k), bp = this.bandPos[f] && this.bandPos[f][t]; if (!bp || bp.hide) return undefined;
      const short = this.FAM[f].short, w = ((bp.s > BAND_FULL_MAX_S ? short.split(' ')[0].length : short.length) * BAND_CW + 2) * bp.s, h = BAND_H * bp.s;
      return [bp.x - w, bp.y - h / 2, bp.x, bp.y + h / 2];
    };
    let v = this.frameOf(list, { maxK: 0.95 }); if (!v) return;
    for (let i = 0; i < 3; i++) {
      const b = label(v.k); if (!b) break;
      const k = v.k, rm = v.room; if (b[0] * k + v.x >= rm[0] - 0.5 && b[2] * k + v.x <= rm[2] + 0.5 && b[1] * k + v.y >= rm[1] - 0.5 && b[3] * k + v.y <= rm[3] + 0.5) break;
      const v2 = this.frameOf(list, { maxK: 0.95, box: b }); if (!v2) break; v = v2;
    }
    this._stopGlide(); this.view = { x: v.x, y: v.y, k: v.k }; this.applyTransform(true); this._focusView = { ...this.view };
  }
  private followFocus(prev: State) {
    const s = this.state, at = this._focusView, v = this.view;
    const still = !!at && Math.abs(v.k - at.k) < 1e-4 && Math.abs(v.x - at.x) < 0.5 && Math.abs(v.y - at.y) < 0.5;
    if (prev.focusFam && !s.focusFam) {
      const from = this._focusFrom; this._focusFrom = this._focusView = null;
      if (s.isMobile && still && from && !panelOpen(s) && !s.bridgeMode && s.mode !== 'journey') { this._stopGlide(); this.view = from; this.applyTransform(true); }
    } else if (s.isMobile && s.focusFam && prev.focusFam === s.focusFam && prev.legendOpen && !s.legendOpen && still) {
      requestAnimationFrame(() => { this.frameFocus(); });
    }
  }
  focusFamily(k: FamilyId) {
    if (!this.state.focusFam) this._focusFrom = { ...this.view };
    this._focusT = Date.now(); clearInterval(this._focusTick);
    this._focusTick = setInterval(() => { if (Date.now() - this._focusT > 3600 || !this.state.focusFam) { clearInterval(this._focusTick); } this.forceUpdate(); }, 90);
    this.setState((p) => ({ focusFam: p.focusFam === k ? null : k, bridgeMode: false, selectedNodeId: null, selectedEdgeId: null, gearId: null } as State), () => {
      if (!this.state.focusFam) return;
      requestAnimationFrame(() => { this.frameFocus(); });
    });
  }
  resetView() { clearInterval(this._t); this.setState({ year: this.maxYear, selectedNodeId: null, selectedEdgeId: null, gearId: null, breadcrumb: [], mode: 'explore', activeJourney: null, showPaths: false, showListen: false, hoverNodeId: null, playing: false, bridgeMode: false, focusFam: null, openTrait: null, query: '' }, () => { requestAnimationFrame(() => { this.homeView(true); }); }); } // fit once the sheet or journey card is gone: the fit measures what stands at the bottom
  /** Open the year slider, or shut it (it is then only its button among the zoom buttons). On a phone the legend and
   *  the zoom buttons stand on the open slider, so the room for the map changes: a map that was resting at the whole-map fit is fitted again for the new room (the
   *  settle alone would not do it when the slider opens, since the view is then larger than the new fit). */
  toggleTimeline() {
    const f = this.state.isMobile && !this.overlayUp(this.state) && !this.state.focusFam ? this.fitCalc() : null;
    const atFit = !!f && Math.abs(this.view.k - f.k) <= f.k * 0.01 && Math.abs(this.view.x - f.x) < 2 && Math.abs(this.view.y - f.y) < 2;
    this.setState((p) => ({ timeline: !p.timeline } as State), () => { requestAnimationFrame(() => { if (atFit) this.fitView(true); else this.settleOut(); }); });
  }
  toggleImmersive() { this.setState((p) => ({ immersive: !p.immersive } as State), () => { this.fitView(true); }); }
  toggleFs() {
    const el: any = this.rootRef.current || document.documentElement, d: any = document;
    const canFs = !!(el.requestFullscreen || el.webkitRequestFullscreen);
    if (!canFs) { this.toggleImmersive(); return; }
    const fsEl = d.fullscreenElement || d.webkitFullscreenElement;
    try {
      const p = fsEl ? (d.exitFullscreen || d.webkitExitFullscreen).call(d) : (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
      if (p && p.catch) { p.catch(() => { this.toggleImmersive(); }); }
    } catch { this.toggleImmersive(); }
  }
  toggleTrait(key: string) { this.setState((p) => ({ openTrait: p.openTrait === key ? null : key } as State)); }
  doFit() { const vp = this.viewportRef.current; if (!vp) return false; const r = vp.getBoundingClientRect(); if (r.width < 60 || r.height < 60) return false; this.syncAppHeight(); this.homeView(false); this._fitDone = true; return true; }

  // ── lifecycle: pointer / wheel / gesture plumbing ────────────────────────
  componentDidMount() {
    this.syncAppHeight(); // before the first paint, so the bottom controls do not start in one place and move
    this.ensureData();
    const vp = this.viewportRef.current!;
    this._onDown = (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if ((e.target as Element).closest('[data-ui]')) return;
      this._stopGlide(); this._suppressClick = false;
      this._ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
      const ids = Object.keys(this._ptrs);
      if (ids.length >= 2) { try { vp.setPointerCapture(e.pointerId); } catch { /* ignore */ } }
      if (ids.length === 1) {
        this.dragging = true; this._moved = false; this._start = { x: e.clientX, y: e.clientY, vx: this.view.x, vy: this.view.y };
        this._vel = { x: 0, y: 0 }; this._last = { x: e.clientX, y: e.clientY, t: (e.timeStamp || performance.now()) };
        vp.style.cursor = 'grabbing'; clearTimeout(this._hoverT); this._clearHoverDim();
      } else if (ids.length >= 2) { this.dragging = false; this._pinch = null; this._moved = true; this._suppressClick = true; this._vel = { x: 0, y: 0 }; }
    };
    // a pan that started on a node must not fire that node's click
    this._onClickCapture = (e) => {
      if (this._suppressClick && !(e.target as Element).closest('[data-ui]')) { this._suppressClick = false; e.stopPropagation(); e.preventDefault(); }
    };
    vp.addEventListener('click', this._onClickCapture, true);
    this._onMove = (e) => {
      if (this._ptrs[e.pointerId]) this._ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
      const ids = Object.keys(this._ptrs);
      if (ids.length >= 2) {
        const a = this._ptrs[ids[0]], b = this._ptrs[ids[1]];
        const dist = Math.hypot(a.x - b.x, a.y - b.y); if (dist < 1) return;
        const r = vp.getBoundingClientRect();
        const midX = (a.x + b.x) / 2 - r.left, midY = (a.y + b.y) / 2 - r.top;
        if (!this._pinch) { this.grab(); this._pinch = { dist, k: this.view.k, vx: this.view.x, vy: this.view.y }; this._setPerf(true, true); return; }
        const nk = Math.min(this.KMAX, Math.max(Math.min(0.12, this.kMin), this._pinch.k * (dist / this._pinch.dist)));
        const wx = (midX - this._pinch.vx) / this._pinch.k, wy = (midY - this._pinch.vy) / this._pinch.k;
        this.view = { x: midX - wx * nk, y: midY - wy * nk, k: nk }; this.applyTransform(false);
        return;
      }
      if (!this.dragging) return;
      const dx = e.clientX - this._start.x, dy = e.clientY - this._start.y;
      const thresh = e.pointerType === 'mouse' ? 4 : 7;
      if (!this._moved && Math.abs(dx) + Math.abs(dy) > thresh) {
        this._moved = true; this._suppressClick = true;
        if (this._animUntil > performance.now()) { this.grab(); this._start.vx = this.view.x - dx; this._start.vy = this.view.y - dy; }
        // plain pans need no perf mode any more: the node layer is compositor-moved and the edges are blitted from cache
        const w0 = this.worldRef.current; if (w0) w0.style.pointerEvents = 'none';
      }
      if (this._moved) {
        const t = (e.timeStamp || performance.now()), L = this._last || { x: e.clientX, y: e.clientY, t }, dt = Math.max(1, t - L.t);
        const vx = (e.clientX - L.x) / dt, vy = (e.clientY - L.y) / dt;
        this._vel = { x: this._vel.x * 0.7 + vx * 0.3, y: this._vel.y * 0.7 + vy * 0.3 };
        this._last = { x: e.clientX, y: e.clientY, t };
      }
      if (!this._moved && this._animUntil > performance.now()) return; // a touch that has not become a drag leaves a running move alone
      this.view.x = this._start.vx + dx; this.view.y = this._start.vy + dy; this.applyTransform(false);
    };
    this._onUp = (e) => {
      delete this._ptrs[e.pointerId];
      const ids = Object.keys(this._ptrs);
      if (ids.length < 2 && this._pinch) { this._pinch = null; this.setLod(false); }
      if (ids.length === 1) { const rem = this._ptrs[ids[0]]; this.dragging = true; this._moved = true; this._start = { x: rem.x, y: rem.y, vx: this.view.x, vy: this.view.y }; this._vel = { x: 0, y: 0 }; this._last = { x: rem.x, y: rem.y, t: performance.now() }; return; }
      if (ids.length === 0 && this.dragging) {
        this.dragging = false; vp.style.cursor = 'grab';
        const w1 = this.worldRef.current; if (w1) w1.style.pointerEvents = '';
        if (this._moved && !this.settleOut()) { this._startGlide(); }
        if (!this._glide) this._setPerf(false);
        const s = this.state;
        if (!this._moved) {
          const tgt = e.target as Element;
          // A tap outside the open legend puts the legend away and does nothing else: a family picked in it stays
          // focused, and it takes the next tap away to let go of that. On a phone the legend is a popover and any
          // tap outside puts it away; on a wider screen it is a standing panel, open from the start, and goes only
          // once a family is focused (it has been used; a stray click must not take the key away). (Only where
          // the legend is really on screen: under a sheet, a journey card or immersive mode it is hidden while
          // still counted open.)
          if (s.legendOpen && (s.isMobile || s.focusFam) && !(tgt.closest && tgt.closest('[data-node],[data-band]'))) {
            const lg = this.rootRef.current && this.rootRef.current.querySelector('.gx-legend');
            if (lg && getComputedStyle(lg).display !== 'none') { this.setState({ legendOpen: false }); return; }
          }
          if (!(tgt.closest && tgt.closest('[data-node],[data-band]'))) { const hit = this.hitEdge(e.clientX, e.clientY); if (hit) { this.selectEdge(hit); return; } }
          if (s.mode !== 'journey' && (panelOpen(s) || s.showListen || s.showPaths || s.focusFam)) { this.setState({ selectedNodeId: null, selectedEdgeId: null, gearId: null, breadcrumb: [], showListen: false, showPaths: false, focusFam: null }); }
        }
      }
    };
    this._onWheel = (e) => {
      e.preventDefault(); this._stopGlide();
      // Trackpad vs wheel: trackpads emit 2D/fractional pixel deltas where wheelDeltaY === -3*deltaY; wheels/trackballs don't.
      const now = Date.now(); const we = e as WheelEvent & { wheelDeltaY?: number };
      const padSig = e.deltaMode === 0 && !e.ctrlKey && ((e.deltaX !== 0 && !e.shiftKey) || (we.wheelDeltaY !== undefined && we.wheelDeltaY !== 0 && we.wheelDeltaY === -3 * e.deltaY) || (we.wheelDeltaY === undefined && !Number.isInteger(e.deltaY)));
      if (padSig) this._padUntil = now + 400; else if (this._padUntil && now < this._padUntil && e.deltaMode === 0) this._padUntil = now + 400;
      const isPad = !!(this._padUntil && now < this._padUntil);
      const notched = !isPad && !e.shiftKey;
      const isZoom = e.ctrlKey || e.metaKey || notched;
      if (!isZoom) {
        if (e.shiftKey && e.deltaX === 0) { const m0 = e.deltaMode === 1 ? 16 : 1; this.view.x -= e.deltaY * m0; this.applyTransform(false); return; }
        const m = e.deltaMode === 1 ? 16 : 1; this.view.x -= e.deltaX * m; this.view.y -= e.deltaY * m; this.applyTransform(false); return;
      }
      const r = vp.getBoundingClientRect(); const mx = e.clientX - r.left, my = e.clientY - r.top;
      const wx = (mx - this.view.x) / this.view.k, wy = (my - this.view.y) / this.view.k;
      const dy = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 800 : 1);
      const f = notched ? Math.exp(-Math.max(-150, Math.min(150, dy)) * 0.0012) : Math.exp(-e.deltaY * 0.012);
      const nk = Math.min(this.KMAX, Math.max(this.kMin, this.view.k * f));
      this.view = { x: mx - wx * nk, y: my - wy * nk, k: nk }; this.applyTransform(false);
    };
    // The viewport is overflow:hidden; browsers can still scroll it (focus, find-in-page, scrollIntoView), which
    // would silently shift the whole map. Keep it pinned.
    vp.addEventListener('scroll', () => { if (vp.scrollTop || vp.scrollLeft) { vp.scrollTop = 0; vp.scrollLeft = 0; } });
    vp.addEventListener('pointerdown', this._onDown);
    window.addEventListener('pointermove', this._onMove);
    window.addEventListener('pointerup', this._onUp);
    this._onCancel = (e) => {
      delete this._ptrs[e.pointerId]; if (this._pinch) { this._pinch = null; this.setLod(false); }
      const ids = Object.keys(this._ptrs);
      if (ids.length === 1) { const rem = this._ptrs[ids[0]]; this.dragging = true; this._moved = true; this._start = { x: rem.x, y: rem.y, vx: this.view.x, vy: this.view.y }; }
      else if (ids.length === 0) { this.dragging = false; this._moved = true; vp.style.cursor = 'grab'; const w2 = this.worldRef.current; if (w2) w2.style.pointerEvents = ''; this._setPerf(false); this.settleOut(); }
    };
    window.addEventListener('pointercancel', this._onCancel);
    vp.addEventListener('wheel', this._onWheel, { passive: false });
    // iOS Safari: block native page pinch-zoom (it ignores user-scalable=no) so our pointer pinch owns the gesture
    this._onGesture = (e) => { e.preventDefault(); };
    ['gesturestart', 'gesturechange', 'gestureend'].forEach((n) => { document.addEventListener(n, this._onGesture, { passive: false }); });
    // iOS: block long-press context menu / callout on the map surface
    this._onCtx = (e) => { if (!(e.target as Element).closest('.gx-panel')) e.preventDefault(); };
    vp.addEventListener('contextmenu', this._onCtx);
    // belt-and-braces: kill Safari's scaling touchmove inside the viewport
    this._onTm = (e) => { const te = e as TouchEvent & { scale?: number }; if (te.scale !== undefined && te.scale !== 1) e.preventDefault(); };
    vp.addEventListener('touchmove', this._onTm, { passive: false });

    this._onResize = () => { const m = window.innerWidth <= 720, refit = () => requestAnimationFrame(() => { this.syncAppHeight(); this.homeView(false); }); if (m !== this.state.isMobile) this.setState({ isMobile: m }, refit); else { this.forceUpdate(); refit(); } }; // (the header is laid out from the width at render: see headTight) // refit only once the layout for the new width is in place
    window.addEventListener('resize', this._onResize);
    window.addEventListener('scroll', this._onScroll, { passive: true });
    this._onFs = () => { const d: any = document; this.setState({ isFs: !!(d.fullscreenElement || d.webkitFullscreenElement) }); requestAnimationFrame(() => { this.fitView(false); }); };
    document.addEventListener('fullscreenchange', this._onFs);
    document.addEventListener('webkitfullscreenchange', this._onFs);

    (window as any).__atlas = this; // handy for debugging from the console / Playwright
    this._fitDone = false;
    requestAnimationFrame(() => { this.doFit(); });
    setTimeout(() => { this.doFit(); }, 120);
    setTimeout(() => { this.doFit(); }, 360);
    // after the last of those, which would undo the framing of what the address opens
    if (this.readAddress()) this._addrT = window.setTimeout(this.openAddress, 380); else this.writeAddress();
    window.addEventListener('hashchange', this._onHash);
  }
  private _addrT = 0;
  private _onHash = () => { this.followAddress(); };

  /** The collapsed phone sheet is as tall as its content (a genre's title card varies by style and by web-font load),
   *  and so is a journey's card, so the height is measured and published as --peek-h for the controls above it. */
  private _peekEl: HTMLElement | null = null;
  private _peekRO: ResizeObserver | null = null;
  private writePeek = () => { const r = this.rootRef.current, e = this._peekEl; if (r && e) r.style.setProperty('--peek-h', e.offsetHeight + 'px'); };
  private syncPeek() {
    const root = this.rootRef.current; if (!root) return;
    const el = root.classList.contains('gx-peek') ? root.querySelector<HTMLElement>('.gx-panel') : root.classList.contains('gx-jour') ? root.querySelector<HTMLElement>('.gx-journey') : null;
    if (el === this._peekEl) return;
    if (this._peekRO) this._peekRO.disconnect();
    this._peekEl = el;
    if (!el) { root.style.removeProperty('--peek-h'); return; }
    this.writePeek();
    if (typeof ResizeObserver !== 'undefined') { if (!this._peekRO) this._peekRO = new ResizeObserver(this.writePeek); this._peekRO.observe(el); }
  }

  componentDidUpdate(_p: unknown, prev: State) {
    this.syncPeek();
    if (prev.selectedNodeId !== this.state.selectedNodeId || prev.gearId !== this.state.gearId) this.writeAddress();
    // from one piece of gear to another (the maker's list stands at the foot of the page): the new page starts at its top
    if (prev.gearId && this.state.gearId && prev.gearId !== this.state.gearId) { const e = this.rootRef.current?.querySelector('.gx-panel-gear'); if (e) e.scrollTop = 0; }
    if (this.state.isMobile && this.overlayUp(prev) && !this.overlayUp(this.state)) requestAnimationFrame(() => { this.settleOut(); });
    this.followFocus(prev);
    // a lineage trail too long for its room scrolls sideways (.gx-crumb): show its newest step, not its first
    if (prev.breadcrumb !== this.state.breadcrumb || prev.selectedNodeId !== this.state.selectedNodeId || prev.focusFam !== this.state.focusFam) {
      const c = this.rootRef.current && this.rootRef.current.querySelector('.gx-crumb'); if (c) c.scrollLeft = c.scrollWidth;
    }
    if (this._ready && !this._fitDone) { this.doFit(); return; }
    const w = this.worldRef.current;
    if (w && !w.style.transform) { this.applyTransform(false); }
    this.requestDraw();
  }

  componentWillUnmount() {
    clearInterval(this._t); clearTimeout(this._hoverT); this._stopGlide(); clearInterval(this._focusTick);
    clearTimeout(this._addrT); window.removeEventListener('hashchange', this._onHash);
    if (this._insetProbe) { this._insetProbe.remove(); this._insetProbe = null; }
    if (this._peekRO) { this._peekRO.disconnect(); this._peekRO = null; } this._peekEl = null;
    if (this._lodT) { clearTimeout(this._lodT); this._lodT = null; }
    if (this._drawReq != null) { cancelAnimationFrame(this._drawReq); this._drawReq = null; } // StrictMode remounts this instance
    const vp = this.viewportRef.current;
    if (vp) vp.removeEventListener('click', this._onClickCapture, true);
    window.removeEventListener('pointermove', this._onMove);
    window.removeEventListener('pointerup', this._onUp);
    window.removeEventListener('pointercancel', this._onCancel);
    window.removeEventListener('resize', this._onResize); window.removeEventListener('scroll', this._onScroll);
    document.removeEventListener('fullscreenchange', this._onFs);
    document.removeEventListener('webkitfullscreenchange', this._onFs);
    ['gesturestart', 'gesturechange', 'gestureend'].forEach((n) => { document.removeEventListener(n, this._onGesture); });
    if (vp) { vp.removeEventListener('pointerdown', this._onDown); vp.removeEventListener('wheel', this._onWheel); vp.removeEventListener('contextmenu', this._onCtx); vp.removeEventListener('touchmove', this._onTm); }
  }

  // ── derived helpers for the panel ────────────────────────────────────────
  jEdge(e: GEdge) {
    const st = this.state.activeJourney; if (!st) return false;
    const steps = st.steps;
    for (let i = 0; i < this.state.journeyStep; i++) { const f = steps[i].id, t = steps[i + 1].id; if ((e.from === f && e.to === t) || (e.from === t && e.to === f)) return true; }
    return false;
  }
  dot(fam: string): React.CSSProperties { return { width: '9px', height: '9px', borderRadius: '50%', background: this.hex(fam), flex: '0 0 auto' }; }

  // ── render ───────────────────────────────────────────────────────────────
  render() {
    const ok = this.ensureData();
    const s = this.state;
    const year = s.year;
    const inJourney = s.mode === 'journey' && !!s.activeJourney;
    const active = s.selectedNodeId || s.hoverNodeId;
    let rel: Set<string> | null = null;
    if (active && ok) { rel = new Set([active]); this.EDGES.forEach((e) => { if (e.from === active) rel!.add(e.to); if (e.to === active) rel!.add(e.from); }); }
    const gear = s.gearId ? this.gearById[s.gearId] : null;
    if (gear) rel = new Set(this.gearGenres(gear));
    let jset: Set<string> | null = null, curJ: string | null = null;
    if (inJourney) { jset = new Set(s.activeJourney!.steps.map((x) => x.id)); curJ = s.activeJourney!.steps[s.journeyStep].id; }
    let bridgeSet: Set<string> | null = null;
    if (s.bridgeMode && ok) { bridgeSet = new Set(); this.EDGES.forEach((e) => { if (e.rel === 'bridge') { bridgeSet!.add(e.from); bridgeSet!.add(e.to); } }); }

    // Edge appearance is computed into typed arrays and painted by drawEdges() after this render commits.
    if (ok) this.edgeTargets(this._hoverEdgeId);

    const curSvc = SVCS.find((v) => v.k === s.svc) || SVCS[0];
    const visCount = this.GENRES.filter((g) => g._root || g.year <= year).length;
    const sel = s.selectedNodeId ? this.byId[s.selectedNodeId] : null;
    const selEdge = s.selectedEdgeId ? this.EDGES.find((x) => x._i === s.selectedEdgeId) : null;
    // The header on a wide screen: the title on the left, the toolbar on the right, and with a genre or a link open
    // the side panel takes 408px off the right, so the toolbar stands left of it (the panel used to lie over it). How
    // much the header gives up depends on the width that leaves: 0 nothing; 1 the toolbar's buttons lose their words
    // and the search box narrows; 2 the title also goes onto two lines; 3 the title goes (a tablet held upright with
    // the panel open has room for the toolbar or the title, and the toolbar is the one that does something).
    const headW = s.isMobile ? 0 : window.innerWidth - (panelOpen(s) ? 408 : 0);
    const headTight = s.isMobile ? 0 : headW >= 940 ? 0 : headW >= 716 ? 1 : headW >= 530 ? 2 : 3; // what each needs, with 20px between title and toolbar
    const iconsOnly = s.isMobile || headTight > 0;
    const rootClass = 'gx-root' + (s.immersive ? ' gx-immersive' : '') + (s.timeline ? '' : ' gx-tl-min') + ((s.isMobile && panelOpen(s)) ? ' gx-sheet' : '') + ((s.isMobile && panelOpen(s) && !s.sheetFull) ? ' gx-peek' : '') + ((!s.isMobile && panelOpen(s)) ? ' gx-side' : '') + ((s.isMobile && s.mode === 'journey' && s.activeJourney) ? ' gx-jour' : '') + (gear ? ' gx-gear' : '') + (headTight ? ' gx-hc gx-hc' + headTight : '');
    const subtitle = s.bridgeMode ? 'Cross-family bridges' : (s.focusFam ? this.FAM[s.focusFam].label : 'How genres descend from one another · 1865 to now');
    const q = fold(s.query.trim());
    const rs = this.rootSpan;
    const mobileSheet = s.isMobile && panelOpen(s);
    const sheetHint = s.sheetFull ? 'Collapse — see the map' : 'Tap for full details';

    // ── search ──
    let sres: { g?: GNode; x?: Gear; sc: number; via: string }[] = [], noRes = false;
    if (ok && q) {
      const scored: { g: GNode; sc: number; via: string }[] = []; const seen: Record<string, { g: GNode; sc: number; via: string }> = {};
      const push = (g: GNode, sc: number, via?: string) => { const cur = seen[g.id]; if (cur) { if (sc < cur.sc) { cur.sc = sc; cur.via = via || ''; } return; } const it = { g, sc, via: via || '' }; seen[g.id] = it; scored.push(it); };
      this.GENRES.forEach((g) => {
        const n = fold(g.name), aka = fold(g.aka || '');
        // Closest name first: an exact match, then a prefix that ends on a word boundary ("minimal" → Minimal Techno
        // before Minimalism), then any other prefix. All three stay ahead of the aka tier (0.2).
        if (n === q) push(g, -1);
        else if (n.indexOf(q) === 0) push(g, /^[\p{L}\p{N}]/u.test(n.slice(q.length)) ? 0 : -0.5);
        else if (aka && aka.indexOf(q) === 0) push(g, 0.2, g.aka);
        else if (n.indexOf(q) >= 0) push(g, 1);
        else if (aka && aka.indexOf(q) >= 0) push(g, 1.2, g.aka);
        else if (fold(this.FAM[g.fam].label).indexOf(q) >= 0) push(g, 4);
      });
      if (q.length >= 2) {
        Object.keys(this.artistMap).forEach((an) => {
          const pos = an.indexOf(q); if (pos < 0) return;
          const rec = this.artistMap[an];
          // A query that is an artist's whole name goes ahead of genres that merely contain it: folded, "T.I." is "ti"
          // and "R.E.M." is "rem", and ten genre names hold those letters. Otherwise prefix > word start > substring.
          const base = an === q ? 0.5 : pos === 0 ? 2 : (an.indexOf(' ' + q) >= 0 ? 2.3 : 2.6);
          rec.ids.forEach((gid, i) => { push(this.byId[gid], base + i * 0.01, rec.name); }); // i preserves specific-first order
        });
      }
      scored.sort((a, b) => a.sc - b.sc || a.g.year - b.g.year);
      // Gear by name or alias: a whole name ("808", "m1", and "tr808" or "autotune" for one written with a hyphen or a space)
      // goes just under a genre of that name, the start of a word in one from three letters on ("mell") above the
      // artists. A kind ("drum machine", "amps", "fx"), a maker ("fender", "roland synths") or a family of models
      // ("offset guitars") lists all of its gear, above the artists; a maker's gear stands in the order of the kinds.
      // So does another name that more than ten pieces share ("percussion").
      const kinds = gearKinds(q), family = gearFamily(q);
      const gear = q.length < 2 ? [] : Object.values(this.gearById).map((x) => {
        const names = [x.name, ...(x.aka || '').split('·')].map((n) => fold(n.trim()).replace(/-/g, ' '));
        const whole = names.indexOf(q.replace(/-/g, ' ')) >= 0 || names.some((n) => n.split(' ').some((_, i, w) => (i < w.length - 1 || /\d/.test(w[i])) && w.slice(i).join('') === q));
        return { x, via: '', sc: whole ? -0.7 : q.length > 2 && names.some((n) => (' ' + n).indexOf(' ' + q) >= 0) ? 1.5 : kinds.includes(x.kind) ? 1.9 : 99 };
      }).map((r) => family?.(r.x) && r.sc > 0 ? { ...r, sc: 1.5 + GEAR_KINDS.indexOf(r.x.kind) * 0.001 } : r).filter((r) => r.sc < 99);
      sres = kinds.length || family || gear.filter((r) => r.sc < 0).length > 10 ? [...scored.slice(0, 10), ...gear].sort((a, b) => a.sc - b.sc)
        : [...scored, ...gear].sort((a, b) => a.sc - b.sc).slice(0, 10);
      noRes = sres.length === 0;
    }

    const svcPicker = (
      <>
        {SVCS.map((v) => { const on = s.svc === v.k; return (
          <button key={v.k} onClick={() => this.setSvc(v.k)} style={{ fontFamily: UI, fontSize: '11px', padding: '5px 11px', borderRadius: '999px', cursor: 'pointer', transition: 'background .25s, color .25s', background: on ? v.c : 'rgba(255,255,255,.04)', color: on ? '#0e0d0c' : '#b6b3ac', border: '1px solid ' + (on ? v.c : 'rgba(255,255,255,.12)'), fontWeight: on ? 600 : 400 }}>{v.n}</button>
        ); })}
      </>
    );

    const linkRow = (e: GEdge, otherId: string, key: string) => {
      const o = this.byId[otherId];
      return (
        <div key={key} style={css('margin-bottom:13px;')}>
          <div style={css('display:flex;align-items:center;gap:9px;cursor:pointer;')} onClick={() => this.selectNode(otherId, true)}>
            <span style={this.dot(o.fam)}></span>
            <span style={css('flex:1;font-size:14.5px;color:#edebe8;font-weight:500;')}>{o.name}</span>
            <span style={css("font-variant-numeric:tabular-nums;font-size:11px;color:#8d877b;")}>{Math.round(e.strength * 100)}%</span>
          </div>
          <div style={css('padding-left:18px;margin-top:6px;height:3px;background:rgba(255,255,255,.07);border-radius:2px;overflow:hidden;')}><div style={{ width: Math.round(e.strength * 100) + '%', height: '100%', background: this.hex(o.fam), borderRadius: '2px', transition: 'width .4s' }}></div></div>
          <div onClick={() => this.selectEdge(e._i)} className="hv-mid" style={css('padding-left:18px;margin-top:6px;font-size:11.5px;color:#969187;cursor:pointer;')}>{REL_LABEL[e.rel]} ↗</div>
        </div>
      );
    };

    let preds: React.ReactNode[] = [], descs: React.ReactNode[] = [], cross: React.ReactNode[] = [];
    if (sel) {
      const pIn: GEdge[] = [], pOut: GEdge[] = [];
      this.EDGES.forEach((e) => {
        // Adjacency and cross-family links are listed apart; a revival is descent (as for the trunk), so the genre it
        // revives stands under Predecessors and the revival under that genre's Descendants.
        if (e.rel === 'scene' || e.rel === 'bridge') {
          const otherId = e.from === sel.id ? e.to : e.to === sel.id ? e.from : null;
          if (!otherId) return;
          const o = this.byId[otherId];
          cross.push(
            <div key={e._i} onClick={() => this.selectEdge(e._i)} className="hv-bg03" style={css('margin-bottom:10px;padding:11px 12px;border:1px dashed rgba(255,255,255,.12);border-radius:11px;cursor:pointer;')}>
              <div style={css('display:flex;align-items:center;gap:8px;')}>
                <span style={this.dot(o.fam)}></span>
                <span style={css('flex:1;font-size:14px;color:#edebe8;font-weight:500;')} onClick={(ev) => { ev.stopPropagation(); this.selectNode(otherId, true); }}>{o.name}</span>
                <span style={{ ...TAG, fontSize: '10.5px', color: this.hex(o.fam) }}>{REL_LABEL[e.rel]}</span>
              </div>
              <div style={css('font-size:12px;color:#969187;line-height:1.45;margin-top:6px;')}>{e.note}</div>
            </div>,
          );
        } else {
          if (e.to === sel.id) pIn.push(e);
          else if (e.from === sel.id) pOut.push(e);
        }
      });
      // Strongest link first; equal strengths keep the order of the data. The first row is not always the trunk,
      // which prefers an origin link and the genre's own family before strength.
      const byStrength = (a: GEdge, b: GEdge) => b.strength - a.strength;
      preds = pIn.sort(byStrength).map((e) => linkRow(e, e.from, e._i));
      descs = pOut.sort(byStrength).map((e) => linkRow(e, e.to, e._i));
    }

    const plq = sel ? (s.svc === 'spotify' ? sel.name + ' essential' : s.svc === 'youtube' ? sel.name + ' music mix' : sel.name) : '';

    return (
      <div ref={this.rootRef} className={rootClass} style={css('position:fixed;inset:0;overflow:hidden;background:#0e0d0c;color:#edebe8;')}>

        <div ref={this.viewportRef} style={css('position:absolute;inset:0;cursor:grab;overflow:hidden;touch-action:none;')}>
          <canvas ref={this.canvasRef} aria-hidden="true" style={css('position:absolute;left:0;top:0;pointer-events:none;')}></canvas>
          <div ref={this.worldRef} style={{ position: 'absolute', left: 0, top: 0, width: this.WW + 'px', height: this.WH + 'px', transformOrigin: '0 0', willChange: 'transform', backfaceVisibility: 'hidden' }}>

            {ok && this.famOrder.slice(0, -1).map((k, di) => {
              const y = this.LANE[k].hi;
              const x0 = Math.min(this.famStart[k] || this.MX0, this.famStart[this.famOrder[di + 1]] || this.MX0) - 170;
              return <div key={'dv' + k} style={{ position: 'absolute', left: x0 + 'px', top: y + 'px', width: (this.WW - x0) + 'px', height: '1px', background: 'linear-gradient(90deg,transparent,rgba(255,255,255,.045) 12%,rgba(255,255,255,.045),transparent)' }}></div>;
            })}

            <div style={{ position: 'absolute', left: (this.RX - 170) + 'px', top: rs.y0 + 'px', width: '340px', height: (rs.y1 - rs.y0) + 'px', borderRadius: '26px', background: 'linear-gradient(180deg,rgba(255,255,255,.022),rgba(255,255,255,.012))', border: '1px solid rgba(255,255,255,.05)' }}></div>
            <div className="gx-near" style={{ position: 'absolute', left: this.RX + 'px', top: (rs.y0 + 26) + 'px', transform: 'translateX(-50%)', textAlign: 'center', ...TAG, color: '#8d877b', width: '290px', lineHeight: 1.35, textWrap: 'balance' } as React.CSSProperties}>
              <div style={css('font-size:15px;')}>Antecedents · before 1865</div>
              <div style={css('font-size:11px;color:#7e786d;margin-top:5px;font-weight:500;text-transform:none;letter-spacing:.01em;')}>Western art-music traditions · read downward · not on the timeline</div>
            </div>
            <div style={{ position: 'absolute', left: '700px', top: 0, width: '1px', height: this.WH + 'px', background: 'linear-gradient(180deg,transparent 0,rgba(255,255,255,.11) 2%,rgba(255,255,255,.11) 98%,transparent)' }}></div>
            <div className="gx-near" style={css("position:absolute;left:700px;top:52px;transform:translateX(-50%);text-align:center;font-family:var(--f);font-stretch:80%;font-weight:700;letter-spacing:.07em;color:#7e786d;white-space:nowrap;text-transform:uppercase;")}>
              <div style={css('font-size:15px;')}>1865 · the genre era begins</div>
              <div style={css('font-size:11px;color:#7e786d;margin-top:5px;font-weight:500;text-transform:none;letter-spacing:.01em;')}>Timeline, stretched toward now</div>
            </div>
            {ok && RULER_YEARS.slice(1).map((y) => { const x = this.xFromYear(y), a = y % 50 === 0 ? 0.075 : 0.032; return (
              <div key={'tk' + y} style={{ position: 'absolute', left: x + 'px', top: 0, width: '1px', height: this.WH + 'px', background: 'linear-gradient(180deg,transparent 0,rgba(255,255,255,' + a + ') 2%,rgba(255,255,255,' + a + ') 98%,transparent)' }}></div>
            ); })}
            {/* lane labels: positions and sizes per zoom tier come from bandCss() */}
            {ok && <div data-band="stem" className="gx-band gx-band-stem" style={{ textShadow: LABEL_HALO }}><span className="gx-band-s">Antecedents</span><span className="gx-band-f">Antecedents · before 1865</span></div>}
            {ok && this.famOrder.map((k) => { const fam = this.FAM[k]; return (
              <div key={'band' + k} data-band={k} className={'gx-band' + ((s.focusFam ? s.focusFam !== k : (inJourney || !!rel || s.bridgeMode)) ? ' gx-band-dim' : '') + (this.famYear[k] > year ? ' gx-band-off' : '')} onClick={() => this.focusFamily(k)} style={{ '--c': this.hex(k), textShadow: LABEL_HALO } as React.CSSProperties}><span className="gx-band-s">{fam.short.split(' ')[0]}</span><span className="gx-band-f">{fam.short}</span></div>
            ); })}


            {ok && (this._litRender = new Set<string>()) && this.GENRES.map((g) => {
              const vis = !!g._root || g.year <= year;
              let dim: boolean;
              if (inJourney) dim = !jset!.has(g.id);
              else if (s.bridgeMode) dim = !(g.role === 'hybrid' || bridgeSet!.has(g.id));
              else if (rel) dim = !rel.has(g.id);
              else if (s.focusFam) dim = g.fam !== s.focusFam;
              else dim = false;
              if (vis && !dim) this._litRender!.add(g.id);
              const isSel = g.id === s.selectedNodeId, cur = g.id === curJ, glow = isSel || cur;
              const r = this.nodeR(g);
              const scale = !vis ? 0.4 : 1;
              const op = !vis ? 0 : (dim ? ((active && s.focusFam && g.fam === s.focusFam) ? 0.42 : DIM_INACTIVE) : 1);
              const hx = this.hex(g.fam);
              // Tinted-glass discs (.gx-disc): lit from above in the family colour, with a soft glow that swells when selected
              // or is the current journey step. The role shows in the make: foundational adds a halo ring, a hybrid
              // blends its two families, a revival is a dashed shell, a rising genre carries a pulsing ring.
              // The disc's material is CSS (.gx-disc in atlas.css): tinted glass lit from above, with a soft glow. It
              // only needs the family colours here; how dense the glass is follows the zoom tier.
              const discClass = 'gx-disc' + (g.role === 'hybrid' && g.fam2 ? ' gx-disc-hybrid' : g.role === 'revival' ? ' gx-disc-revival' : '') + (g.role === 'foundational' ? ' gx-disc-found' : '') + (glow ? ' gx-disc-on' : '');
              const lit = vis && (glow || (!!rel && rel.has(g.id)) || (inJourney && !dim));
              return (
                <div key={g.id} data-node="" className={(lit ? 'gx-lit' : '') + (glow ? ' gx-sel' : '') || undefined} onClick={() => this.selectNode(g.id, false)} style={{ position: 'absolute', left: g.x + 'px', top: g.y + 'px', transform: 'translate(-50%,-50%) scale(' + scale + ')', opacity: op, pointerEvents: vis ? 'auto' : 'none', transition: 'opacity .22s ease, transform .35s cubic-bezier(.22,.61,.36,1)', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', width: (2 * r + 64) + 'px', zIndex: isSel ? 600 : (cur ? 590 : (g.role === 'rising' ? 560 : 300) - this.rank[g.id]) }}>
                  <div className={discClass} onMouseEnter={() => this.setHover(g.id)} onMouseLeave={() => this.setHover(null)} style={{ width: (2 * r) + 'px', height: (2 * r) + 'px', '--c': this.FAM[g.fam].rgb, '--c2': this.FAM[g.fam2 || g.fam].rgb } as React.CSSProperties}>
                    {(g.role === 'rising' || g.role === 'revival') && <div style={{ position: 'absolute', inset: '-7px', borderRadius: '50%', border: (g.role === 'revival' ? '1.5px dotted ' : '2px solid ') + hx, opacity: g.role === 'rising' ? 0.9 : 0.55, animation: g.role === 'rising' ? 'gxpulse 2.6s ease-out infinite' : 'none', pointerEvents: 'none' }}></div>}
                  </div>
                  <div className="gx-nl" data-name={g.id} data-lt={this.labelTier[g.id]} style={{ textAlign: 'center', maxWidth: (g._root ? ROOT_NAME_W : 2 * r + 150) + 'px', padding: '0 4px' }}>
                    <div style={{ fontStretch: '84%', fontSize: (isSel ? 14.5 : 12.5) + 'px', fontWeight: 600, color: isSel ? '#ffffff' : (dim ? '#7e786d' : '#ebe8e2'), lineHeight: 1.12, transition: 'color .4s, font-size .3s', textShadow: LABEL_HALO }}>{g.name}</div>
                    <div className="gx-ny" style={{ fontVariantNumeric: 'tabular-nums', fontSize: '10.5px', fontWeight: 500, color: g.role === 'rising' ? hx : (dim ? '#5c5850' : '#9a958b'), marginTop: '2px', transition: 'color .4s', textShadow: LABEL_HALO }}>{g.role === 'rising' ? (this.fmtYear(g.year) + ' · rising') : this.fmtYear(g.year)}</div>
                  </div>
                </div>
              );
            })}

          </div>
        </div>

        <style>{LOD_CSS + (ok ? this.bandCss() : '') + (ok && gear ? this.gearCss(gear) : '')}</style>
        <svg width="0" height="0" aria-hidden="true" style={css('position:absolute;')}>
          <filter id="gx-melt" x="-10%" y="-20%" width="120%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.011 0.02" numOctaves="2" seed="4" /><feDisplacementMap in="SourceGraphic" scale="15" xChannelSelector="R" yChannelSelector="G" /></filter>
        </svg>
        {/* header scrim + time ruler (pinned to the viewport; positions are written in syncRuler) */}
        <div className="gx-scrim" aria-hidden="true"></div>
        <div className="gx-ruler" aria-hidden="true">
          <div ref={this.rulerRef} style={css('position:absolute;left:0;top:0;height:100%;will-change:transform;')}>
            {RULER_YEARS.map((y) => (
              <div key={y} className={'gx-tick' + (y % 50 === 0 || y === 1865 ? ' gx-tick-major' : '')} style={{ opacity: y > year && y !== 1865 ? 0.3 : 1 }}><span>{y}</span></div>
            ))}
          </div>
        </div>

        {/* title */}
        <div data-ui="" className="gx-title-wrap" style={css('position:absolute;top:calc(22px + var(--hd));left:28px;z-index:20;pointer-events:none;')}>
          <div className="gx-title-main" style={{ ...DISPLAY, fontSize: '25px', lineHeight: 1, color: '#f6f5f2' }}><span>The Music Genre</span> <span>Lineage Atlas</span></div>
          <div className="gx-title-sub" style={css("font-size:12.5px;font-weight:500;color:#9a958b;margin-top:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;")}>{subtitle}</div>
        </div>

        {/* top bar: search + mode buttons */}
        <div data-ui="" className="gx-top" style={css('position:absolute;top:calc(20px + var(--hd));right:26px;z-index:24;display:flex;gap:10px;')}>
          <div className="gx-search" style={css('position:relative;')}>
            <input value={s.query} onChange={(e) => this.setState({ query: e.target.value })} placeholder={iconsOnly ? 'Search' : 'Genres, artists or gear…'} aria-label="Search genres, artists or gear" style={css("font-family:var(--f);font-size:12.5px;padding:9px 30px 9px 13px;width:196px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.13);color:#f3f1ee;border-radius:9px;outline:none;")} />
            {q.length > 0 && (
              <>
                <button onClick={() => this.setState({ query: '' })} className="hv-white" aria-label="Clear search" style={css('position:absolute;right:6px;top:50%;transform:translateY(-50%);background:none;border:none;color:#9a958b;font-size:12px;cursor:pointer;line-height:1;padding:4px;')}>✕</button>
                <div className="gxscroll gx-srch-dd" style={css('position:absolute;top:44px;right:0;width:min(302px,88vw);max-height:56vh;overflow-y:auto;background:#191816;border:1px solid rgba(255,255,255,.12);border-radius:13px;padding:7px;box-shadow:0 24px 70px rgba(0,0,0,.6);z-index:40;')}>
                  {sres.map((x) => { const g = x.g; if (!g) { const it = x.x!; return (
                    <button key={'gear' + it.id} data-gear={it.id} onClick={() => this.selectGear(it.id)} className="hv-bg06" style={css('display:flex;align-items:center;gap:10px;width:100%;text-align:left;background:none;border:none;border-radius:9px;padding:9px 10px;cursor:pointer;')}>
                      <span style={css('width:9px;height:9px;border-radius:2px;border:1.5px solid #b6b3ac;box-sizing:border-box;flex:0 0 auto;')}></span>
                      <span style={css('flex:1;min-width:0;')}>
                        <span style={css("display:block;font-family:var(--f);font-size:13.5px;color:#f3f1ee;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;")}>{it.name}</span>
                        <span style={css("display:block;font-size:11px;color:#8d877b;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;")}>{it.kind + (it.genres.length ? ' · shaped ' + count(it.genres.length) : ' · often used in ' + count(it.used!.length))}</span>
                      </span>
                    </button>
                  ); } return (
                    <button key={g.id} onClick={() => this.selectNode(g.id, false)} className="hv-bg06" style={css('display:flex;align-items:center;gap:10px;width:100%;text-align:left;background:none;border:none;border-radius:9px;padding:9px 10px;cursor:pointer;')}>
                      <span style={{ width: '9px', height: '9px', borderRadius: '50%', background: this.hex(g.fam), flex: '0 0 auto' }}></span>
                      <span style={css('flex:1;min-width:0;')}>
                        <span style={css("display:block;font-family:var(--f);font-size:13.5px;color:#f3f1ee;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;")}>{g.name}</span>
                        <span style={css("display:block;font-variant-numeric:tabular-nums;font-size:11px;color:#8d877b;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;")}>{(x.via ? x.via + ' · ' : '') + this.fmtYear(g.year) + ' · ' + this.FAM[g.fam].short}</span>
                      </span>
                    </button>
                  ); })}
                  {noRes && <div style={css('padding:12px 10px;font-size:12.5px;color:#9a958b;')}>No genres, artists or gear match "{s.query}"</div>}
                </div>
              </>
            )}
          </div>
          <button onClick={() => this.setState((p) => ({ showPaths: !p.showPaths } as State))} className="hv-bg10" aria-label="Guided paths" style={btnStyle}><span style={{ opacity: .7 }}>◇</span>{iconsOnly ? '' : ' Guided Paths'}</button>
          <button onClick={() => this.toggleBridges()} className={s.bridgeMode ? '' : 'hv-bg10'} aria-label="Cross-family bridges" aria-pressed={s.bridgeMode} style={s.bridgeMode ? btnOnStyle : btnStyle}>{BRIDGE_ICON}{iconsOnly ? '' : ' Bridges'}</button>
          <button onClick={() => this.resetView()} className="hv-bg10" style={css("font-family:var(--f);font-size:12.5px;padding:9px 15px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.13);color:#e5e2dc;border-radius:9px;cursor:pointer;")} aria-label="Reset">{iconsOnly ? '↺' : 'Reset'}</button>
        </div>

        {/* guided paths list */}
        {s.showPaths && (
          <div data-ui="" className="gxscroll gx-paths" style={css('position:absolute;top:calc(68px + var(--hd));right:26px;width:318px;max-height:74vh;overflow-y:auto;z-index:30;background:#191816;border:1px solid rgba(255,255,255,.1);border-radius:16px;padding:16px;box-shadow:0 24px 70px rgba(0,0,0,.55);')}>
            <div style={css("font-family:var(--f);font-stretch:80%;font-weight:700;font-size:11px;letter-spacing:.07em;color:#7e786d;text-transform:uppercase;margin-bottom:12px;")}>Curated Journeys</div>
            {this.JOURNEYS.map((j) => (
              <button key={j.id} onClick={() => this.startJourney(j.id)} className="hv-bg07" style={css('display:block;width:100%;text-align:left;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.07);border-radius:11px;padding:13px 14px;margin-bottom:9px;cursor:pointer;')}>
                <div style={{ fontStretch: '80%', fontWeight: 700, fontSize: '16.5px', lineHeight: 1.15, color: '#f6f5f2', marginBottom: '4px' }}>{j.title}</div>
                <div style={css('font-size:12px;color:#9a958b;line-height:1.4;')}>{j.subtitle}</div>
              </button>
            ))}
          </div>
        )}

        {/* breadcrumb */}
        {!inJourney && !s.bridgeMode && !s.focusFam && s.breadcrumb.length > 0 && ( /* not with the focus chip: they stand in the same place */
          <div data-ui="" className="gx-crumb" style={css('position:absolute;top:calc(var(--rt) + var(--rh) + 12px);left:50%;transform:translateX(-50%);z-index:18;display:flex;align-items:center;gap:6px;background:#141311;border:1px solid rgba(255,255,255,.08);border-radius:999px;padding:7px 15px;max-width:54vw;')}>
            <span style={css("font-family:var(--f);font-stretch:80%;font-weight:700;font-size:11px;letter-spacing:.07em;color:#6a665d;margin-right:3px;text-transform:uppercase;")}>LINEAGE</span>
            {s.breadcrumb.map((id, i) => (
              <React.Fragment key={id + i}>
                <span style={css('color:#59554d;font-size:13px;')}>{i === 0 ? '' : '›'}</span>
                <button onClick={() => this.selectNode(id, true)} style={{ background: id === s.selectedNodeId ? 'rgba(255,255,255,.1)' : 'transparent', border: 'none', color: id === s.selectedNodeId ? '#f6f5f2' : '#b6b3ac', fontSize: '13px', fontFamily: UI, padding: '3px 9px', borderRadius: '7px', cursor: 'pointer', whiteSpace: 'nowrap' }}>{this.byId[id].name}</button>
              </React.Fragment>
            ))}
          </div>
        )}

        {/* family focus chip */}
        {s.focusFam && (
          <div data-ui="" className="gx-focus" style={css('position:absolute;top:calc(var(--rt) + var(--rh) + 12px);left:50%;transform:translateX(-50%);z-index:18;display:flex;align-items:center;gap:9px;background:#141311;border:1px solid rgba(255,255,255,.08);border-radius:999px;padding:7px 8px 7px 14px;')}>
            <span style={{ width: '9px', height: '9px', borderRadius: '50%', background: this.FAM[s.focusFam].color }}></span>
            <span style={css('font-size:12.5px;color:#e5e2dc;')}>Focused · {this.FAM[s.focusFam].label}</span>
            <button onClick={() => this.setState({ focusFam: null })} className="hv-white" aria-label="Clear focus" style={css('background:rgba(255,255,255,.07);border:none;color:#b6b3ac;width:20px;height:20px;border-radius:50%;cursor:pointer;font-size:11px;line-height:1;')}>✕</button>
          </div>
        )}

        {/* legend */}
        <div data-ui="" className={'gxscroll gx-legend' + (s.legendOpen ? ' gx-legend-open' : '')} style={css('position:absolute;left:28px;bottom:28px;z-index:18;max-height:72vh;overflow-y:auto;background:#12110f;border:1px solid rgba(255,255,255,.08);border-radius:13px;width:228px;')}>
          <button onClick={() => this.setState((p) => ({ legendOpen: !p.legendOpen } as State))} style={css("display:flex;align-items:center;justify-content:space-between;width:100%;background:none;border:none;color:#e5e2dc;cursor:pointer;padding:13px 15px;font-family:var(--f);")}>
            <span style={css("font-family:var(--f);font-stretch:80%;font-weight:700;font-size:11px;letter-spacing:.07em;text-transform:uppercase;color:#9a958b;")}>Legend<span className="gx-lf"> &amp; Filter</span></span>
            <span style={{ display: 'inline-block', transition: 'transform .3s', transform: s.legendOpen ? 'rotate(0deg)' : 'rotate(180deg)', color: '#9a958b', fontSize: '12px' }}>⌃</span>
          </button>
          {s.legendOpen && (
            <div style={css('padding:2px 15px 15px;')}>
              <div style={css("font-family:var(--f);font-stretch:80%;font-weight:700;font-size:10.5px;letter-spacing:.07em;color:#666158;margin:6px 0 9px;text-transform:uppercase;")}>SUPER-FAMILY · tap to focus</div>
              {this.famOrder.map((k) => { const fam = this.FAM[k], on = s.focusFam === k; return (
                <button key={k} onClick={() => this.focusFamily(k)} style={{ display: 'flex', alignItems: 'center', gap: '9px', width: '100%', textAlign: 'left', background: on ? 'rgba(255,255,255,.07)' : 'none', border: 'none', borderRadius: '7px', padding: '5px 7px', marginBottom: '2px', cursor: 'pointer', color: on ? '#f6f5f2' : '#d5d0c7' }}>
                  <span style={{ width: '9px', height: '9px', borderRadius: '50%', background: fam.color, flex: '0 0 auto' }}></span>
                  <span style={css('font-size:12px;')}>{fam.short}</span>
                </button>
              ); })}
              <button onClick={() => this.setState((p) => ({ legendKey: !p.legendKey } as State))} className="hv-bg03" style={css("display:flex;align-items:center;justify-content:space-between;width:100%;background:none;border:1px solid rgba(255,255,255,.08);border-radius:8px;color:#9a958b;cursor:pointer;padding:7px 9px;margin-top:12px;font-family:var(--f);font-stretch:80%;font-weight:700;font-size:10.5px;letter-spacing:.07em;text-transform:uppercase;")}>
                <span>Key · lines &amp; shapes</span>
                <span style={{ display: 'inline-block', transition: 'transform .3s', transform: s.legendKey ? 'rotate(180deg)' : 'rotate(0deg)', fontSize: '11px' }}>⌄</span>
              </button>
              {s.legendKey && (<>
              <div style={css("font-family:var(--f);font-stretch:80%;font-weight:700;font-size:10.5px;letter-spacing:.07em;color:#666158;margin:14px 0 9px;text-transform:uppercase;")}>EDGE TYPE</div>
              <div style={legendRow}><svg width="26" height="6"><line x1="1" y1="3" x2="25" y2="3" stroke="#aaa69d" strokeWidth="2"></line></svg><span style={legendTxt}>Historical origin</span></div>
              <div style={legendRow}><svg width="26" height="6"><line x1="1" y1="3" x2="25" y2="3" stroke="#aaa69d" strokeWidth="2" strokeDasharray="9 7"></line></svg><span style={legendTxt}>Stylistic influence</span></div>
              <div style={legendRow}><svg width="26" height="6"><line x1="1" y1="3" x2="25" y2="3" stroke="#aaa69d" strokeWidth="2" strokeDasharray="2 5"></line></svg><span style={legendTxt}>Production influence</span></div>
              <div style={legendRow}><svg width="26" height="6"><line x1="1" y1="3" x2="25" y2="3" stroke="#aaa69d" strokeWidth="2" strokeDasharray="1 7"></line></svg><span style={legendTxt}>Scene adjacency</span></div>
              <div style={legendRow}><svg width="26" height="6"><line x1="1" y1="3" x2="25" y2="3" stroke="#aaa69d" strokeWidth="2" strokeDasharray="11 5 2 5"></line></svg><span style={legendTxt}>Revival / reinterpretation</span></div>
              <div style={css('display:flex;align-items:center;gap:9px;')}><svg width="26" height="6"><line x1="1" y1="3" x2="25" y2="3" stroke="#edebe8" strokeWidth="3" strokeDasharray="13 5"></line></svg><span style={legendTxt}>Cross-family bridge</span></div>
              <div style={css("font-family:var(--f);font-stretch:80%;font-weight:700;font-size:10.5px;letter-spacing:.07em;color:#666158;margin:14px 0 9px;text-transform:uppercase;")}>NODE ROLE</div>
              <div style={css('display:flex;flex-wrap:wrap;gap:9px 14px;')}>
                <div style={roleRow}><svg width="16" height="16"><circle cx="8" cy="8" r="7" fill="none" stroke="#b6b3ac" strokeWidth="1.2"></circle><circle cx="8" cy="8" r="4.4" fill="#b6b3ac"></circle></svg><span style={roleTxt}>Foundational</span></div>
                <div style={roleRow}><svg width="16" height="16"><circle cx="8" cy="8" r="5.5" fill="#b6b3ac"></circle></svg><span style={roleTxt}>Branch</span></div>
                <div style={roleRow}><svg width="16" height="16"><path d="M4.1 11.9 A5.5 5.5 0 0 1 11.9 4.1 Z" fill="#edebe8"></path><path d="M11.9 4.1 A5.5 5.5 0 0 1 4.1 11.9 Z" fill="#7e786d"></path></svg><span style={roleTxt}>Hybrid</span></div>
                <div style={roleRow}><svg width="16" height="16"><circle cx="8" cy="8" r="5.6" fill="none" stroke="#b6b3ac" strokeWidth="1.5" strokeDasharray="2.4 2"></circle></svg><span style={roleTxt}>Revival</span></div>
                <div style={roleRow}><svg width="16" height="16"><circle cx="8" cy="8" r="7" fill="none" stroke="#b6b3ac" strokeWidth="1" strokeDasharray="1.5 2"></circle><circle cx="8" cy="8" r="4" fill="#b6b3ac"></circle></svg><span style={roleTxt}>Rising</span></div>
              </div>
              </>)}
              <div style={css("font-variant-numeric:tabular-nums;font-size:10.5px;line-height:1.6;color:#666158;margin-top:14px;")}>Drag to pan · mouse wheel or pinch to zoom · trackpad scroll to pan</div>
            </div>
          )}
        </div>

        {/* zoom / fullscreen controls */}
        <div data-ui="" className="gx-ctrl" style={css('position:absolute;right:26px;bottom:120px;z-index:18;display:flex;flex-direction:column;gap:8px;')}>
          <button onClick={() => this.toggleFs()} className="hv-bg10" aria-label="Toggle fullscreen" style={{ ...ctrlBtn, fontSize: '16px' }}>{(s.isFs || s.immersive) ? '⤡' : '⛶'}</button>
          <button onClick={() => this.zoom(1.25)} className="hv-bg10" aria-label="Zoom in" style={ctrlBtn}>+</button>
          <button onClick={() => this.zoom(1 / 1.25)} className="hv-bg10" aria-label="Zoom out" style={ctrlBtn}>−</button>
          <button onClick={() => this.fitView(true)} className="hv-bg10" aria-label="Fit to screen" style={{ ...ctrlBtn, fontSize: '15px' }}>⤢</button>
          {/* the year slider's button: shut, this is all there is of the slider. It shows the year while the map is
              held at one (or history is playing), so a map with genres missing says why. Not in a journey or under a
              phone's sheet, where the slider is not on screen either. */}
          {!inJourney && !mobileSheet && (
            <button onClick={() => this.toggleTimeline()} className="gx-tl-btn hv-bg10" aria-label="Year slider" title="Year slider · play history" aria-pressed={s.timeline} style={{ ...ctrlBtn, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}>
              {s.year < this.maxYear
                ? <span style={css('font-stretch:75%;font-weight:800;font-size:12.5px;font-variant-numeric:tabular-nums;letter-spacing:0;')}>{this.fmtYear(s.year)}</span>
                : <svg width="19" height="19" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="7.2"></circle><path d="M10 5.9V10l2.9 1.9"></path></svg>}
            </button>
          )}
        </div>

        {/* time slider: shut by default, and then not on screen at all: its button stands with the zoom buttons (the
            owner: the open slider "is only really useful once", and a one-line bar in its place was "still in the
            way for exploring") */}
        {!inJourney && s.timeline && (
          <div data-ui="" className="gx-slider" style={css('position:absolute;left:50%;transform:translateX(-50%);bottom:28px;width:min(640px,62vw);z-index:18;background:#141311;border:1px solid rgba(255,255,255,.08);border-radius:15px;padding:14px 22px 16px;')}>
            <div style={css('display:flex;align-items:center;justify-content:space-between;margin-bottom:9px;')}>
              <button onClick={() => this.togglePlay()} className="hv-bg12" style={css("font-family:var(--f);font-size:12.5px;padding:7px 14px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);color:#f3f1ee;border-radius:8px;cursor:pointer;display:flex;align-items:center;gap:7px;")}>{s.playing ? '❚❚ Pause' : '▶ Play history'}</button>
              <div style={css('display:flex;align-items:center;gap:6px;margin-right:-10px;')}>
                <div style={css('text-align:right;')}>
                  <div style={css("font-variant-numeric:tabular-nums;font-size:15px;color:#f6f5f2;")}>{s.year >= this.maxYear ? 'Present' : this.fmtYear(s.year)}</div>
                  <div style={css("font-variant-numeric:tabular-nums;font-size:11px;color:#7e786d;")}>{visCount} of {this.GENRES.length} genres</div>
                </div>
                <button onClick={() => this.toggleTimeline()} aria-label="Hide the year slider" className="hv-bg06" style={css("width:30px;height:30px;display:flex;align-items:center;justify-content:center;background:none;border:none;border-radius:8px;cursor:pointer;padding:0;color:#9a958b;font-size:12px;")}>✕</button>
              </div>
            </div>
            <input type="range" className="gxr" min={0} max={1000} value={Math.round(this.posFromYear(s.year) * 1000)} aria-label="Year" onChange={(e) => { clearInterval(this._t); this.setState({ year: this.yearFromPos(+e.target.value / 1000), playing: false }); }} />
            <div style={css("display:flex;justify-content:space-between;margin-top:3px;font-variant-numeric:tabular-nums;font-size:10.5px;color:#666158;")}>
              {[0, 0.2, 0.4, 0.6, 0.8, 1].map((pp) => <span key={pp}>{pp === 1 ? 'NOW' : this.fmtYear(this.yearFromPos(pp))}</span>)}
            </div>
          </div>
        )}

        {/* journey card */}
        {inJourney && (() => {
          const st = s.activeJourney!, step = st.steps[s.journeyStep], sn = this.byId[step.id];
          const last = s.journeyStep === st.steps.length - 1;
          return (
            <div data-ui="" className="gx-journey" style={css('position:absolute;left:50%;transform:translateX(-50%);bottom:28px;width:min(700px,72vw);z-index:26;background:#181715;border:1px solid rgba(255,255,255,.12);border-radius:18px;padding:19px 24px 18px;box-shadow:0 28px 80px rgba(0,0,0,.6);')}>
              <div style={css('display:flex;align-items:center;justify-content:space-between;margin-bottom:11px;')}>
                <div style={css("font-family:var(--f);font-stretch:80%;font-weight:700;font-size:11px;letter-spacing:.07em;color:#7e786d;text-transform:uppercase;")}>{st.title} · {s.journeyStep + 1} / {st.steps.length}</div>
                <button onClick={() => this.exitJourney()} className="hv-light" style={css("background:none;border:none;color:#9a958b;font-size:12px;cursor:pointer;font-family:var(--f);")}>Exit ✕</button>
              </div>
              <div style={{ ...DISPLAY, fontSize: '26px', lineHeight: 1, marginBottom: '9px', color: this.hex(sn.fam) }}>{sn.name}</div>
              <div style={{ ...PROSE, fontSize: '15.5px', lineHeight: 1.5, color: '#d7d3cb', textWrap: 'pretty' } as React.CSSProperties}>{step.text}</div>
              <div style={css('display:flex;align-items:center;justify-content:space-between;margin-top:16px;')}>
                <div style={css('display:flex;gap:6px;align-items:center;')}>
                  {st.steps.map((x, i) => <span key={x.id + i} style={{ width: '7px', height: '7px', borderRadius: '50%', background: i === s.journeyStep ? this.hex(this.byId[x.id].fam) : 'rgba(255,255,255,.2)', transition: 'background .3s' }}></span>)}
                </div>
                <div style={css('display:flex;gap:9px;')}>
                  <button onClick={() => this.journeyGo(-1)} className="hv-bg10" style={css("font-family:var(--f);font-size:13px;padding:8px 16px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.13);color:#d7d3cb;border-radius:9px;cursor:pointer;")}>← Prev</button>
                  <button onClick={() => (last ? this.exitJourney() : this.journeyGo(1))} className="hv-bright-white" style={css("font-family:var(--f);font-size:13px;padding:8px 18px;background:#edebe8;border:1px solid #edebe8;color:#171614;border-radius:9px;cursor:pointer;font-weight:600;")}>{last ? 'Finish' : 'Next →'}</button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* genre detail panel */}
        {sel && (
          <div data-ui="" className="gxscroll gx-panel gx-panel-genre" style={panelStyle}>
            <div style={css('padding:26px 26px 48px;')}>
              {mobileSheet && (
                <button onClick={() => this.setState((p) => ({ sheetFull: !p.sheetFull } as State))} style={sheetHandleBtn}>
                  <span style={css('width:44px;height:4px;border-radius:2px;background:rgba(255,255,255,.24);')}></span>
                  <span style={css("font-family:var(--f);font-stretch:80%;font-weight:700;font-size:11px;letter-spacing:.07em;color:#9a958b;text-transform:uppercase;")}>{sheetHint}</span>
                </button>
              )}
              {/* title card: set in the genre's own print idiom (see titleStyles.ts and the title-card rules in atlas.css) */}
              <div className={'gx-card gx-card-' + titleStyle(sel) + (mobileSheet ? '' : ' gx-card-flush')} style={{ '--fc': this.hex(sel.fam), '--fcr': this.FAM[sel.fam].rgb, '--fc2': this.hex(sel.fam2 || sel.fam), '--fc2r': this.FAM[sel.fam2 || sel.fam].rgb, '--nk': titleScale(sel.name) } as React.CSSProperties}>
                <div className="gx-card-top">
                  <div className="gx-card-tags">
                    <span className="gx-tag">{this.FAM[sel.fam].label}</span>
                    {sel.fam2 && <span className="gx-tag gx-tag-2">+ {this.FAM[sel.fam2].label}</span>}
                  </div>
                  <button onClick={() => this.closePanel()} className="gx-card-close" aria-label="Close">✕</button>
                </div>
                <div className="gx-card-meta">
                  <span className="gx-tag gx-tag-solid">{STATUS_MAP[sel.role] || 'Classic'}</span>
                  <span className="gx-card-year">emerged {this.fmtYear(sel.year)}</span>
                </div>
                <h2 className="gx-card-name">{sel.name.split(' ').map((w, wi) => <React.Fragment key={wi}>{wi > 0 ? ' ' : ''}<span>{w}</span></React.Fragment>)}</h2>
              </div>
              <div style={{ ...PROSE, fontSize: '16px', lineHeight: 1.5, color: '#ceccc7', textWrap: 'pretty' } as React.CSSProperties}>{sel.def}</div>

              {sel.tempo && (
                <div style={css('margin-top:16px;padding:11px 14px;border:1px solid rgba(255,255,255,.08);border-radius:10px;background:rgba(255,255,255,.02);')}>
                  <div style={css('display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;')}>
                    <span style={css("font-family:var(--f);font-stretch:80%;font-weight:700;font-size:10.5px;letter-spacing:.07em;color:#6a665d;text-transform:uppercase;")}>Avg Tempo</span>
                    <span style={css("font-variant-numeric:tabular-nums;font-size:13.5px;color:#f3f1ee;")}>{sel.tempo}</span>
                  </div>
                  {sel.tempoNote && <div style={css('margin-top:7px;font-size:12px;line-height:1.5;color:#9a958b;')}>{sel.tempoNote}</div>}
                </div>
              )}

              <div style={{ ...sectionHead, margin: '26px 0 11px' }}>Key Traits · tap to expand</div>
              {(sel.traits || []).map((t, i) => { const key = sel.id + ':' + i, open = s.openTrait === key; return (
                <div key={key} style={css('margin-bottom:8px;border:1px solid rgba(255,255,255,.08);border-radius:10px;overflow:hidden;background:rgba(255,255,255,.02);')}>
                  <button onClick={() => this.toggleTrait(key)} className="hv-bg03" style={css("display:flex;align-items:center;justify-content:space-between;width:100%;background:none;border:none;cursor:pointer;padding:10px 13px;color:#e5e2dc;font-family:var(--f);")}>
                    <span style={css('font-size:13px;font-weight:500;')}>{t.k}</span>
                    <span style={{ display: 'inline-block', transition: 'transform .3s', transform: open ? 'rotate(180deg)' : 'rotate(0deg)', color: '#9a958b', fontSize: '12px' }}>⌄</span>
                  </button>
                  {open && <div style={css('padding:0 13px 12px;font-size:13px;line-height:1.5;color:#aaa69d;')}>{t.v}</div>}
                </div>
              ); })}

              <div style={css('margin-top:24px;padding:16px 17px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.07);border-radius:13px;')}>
                <div style={{ ...TAG, fontSize: '11px', color: this.hex(sel.fam), marginBottom: '8px' }}>Why it sounds this way</div>
                <div style={{ ...PROSE, fontSize: '15px', lineHeight: 1.5, color: '#dfdbd4', textWrap: 'pretty' } as React.CSSProperties}>{sel.why}</div>
              </div>

              {this.gearOf[sel.id] && (
                <>
                  <div style={{ ...sectionHead, margin: '26px 0 11px' }}>Key Gear · tap to explore</div>
                  {/* a long list is broken up by kind, each under its name */}
                  {(this.gearOf[sel.id].length > 6 ? GEAR_KINDS.map((k) => this.gearOf[sel.id].filter((x) => x.kind === k)) : [this.gearOf[sel.id]]).filter((l) => l.length).map((l, i, all) => (
                    <div key={l[0].kind} style={{ marginTop: i ? '12px' : 0 }}>
                      {all.length > 1 && <div className="gx-gear-kind" style={css('font-size:12px;color:#9a958b;margin-bottom:6px;')}>{l[0].kind}</div>}
                      <div style={css('display:flex;flex-wrap:wrap;gap:8px;')}>
                        {l.map((x) => <button key={x.id} data-gear={x.id} onClick={() => this.selectGear(x.id)} className="hv-bg09" style={gearChip}>{x.name}</button>)}
                      </div>
                    </div>
                  ))}
                </>
              )}
              {this.usedOf[sel.id] && (
                <>
                  <div style={{ ...sectionHead, margin: '26px 0 11px' }}>Often Used by Its Artists · tap to explore</div>
                  <div className="gx-used" style={css('display:flex;flex-wrap:wrap;gap:8px;')}>
                    {this.usedOf[sel.id].map(({ x, n }) => (
                      <button key={x.id} data-gear={x.id} onClick={() => this.selectGear(x.id)} className="hv-bg09" style={gearChip}>
                        {x.name} <span style={css('font-variant-numeric:tabular-nums;font-size:11.5px;color:#9a958b;white-space:nowrap;')}>{n} of {atlasData.gearSurvey[sel.id].artists.length}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}

              {preds.length > 0 && (<><div style={sectionHead}>Predecessors</div>{preds}</>)}
              {descs.length > 0 && (<><div style={sectionHead}>Descendants</div>{descs}</>)}
              {cross.length > 0 && (<><div style={sectionHead}>Cross-Scene Connections</div>{cross}</>)}

              <div style={{ ...sectionHead, margin: '26px 0 10px' }}>Representative Artists</div>
              <div style={css('font-size:14.5px;color:#d7d3cb;line-height:1.6;')}>{(sel.artists || []).join('  ·  ')}</div>

              <div style={css('display:flex;align-items:center;gap:6px;margin:26px 0 0;flex-wrap:wrap;')}>
                <span style={css("font-family:var(--f);font-stretch:80%;font-weight:700;font-size:10.5px;letter-spacing:.07em;color:#6a665d;text-transform:uppercase;margin-right:3px;")}>Listen via</span>
                {svcPicker}
              </div>
              {(sel.albums || []).length > 0 && (
                <>
                  <div style={{ ...sectionHead, margin: '24px 0 11px' }}>Gateway Albums</div>
                  {sel.albums.map((al, i) => (
                    <a key={i} href={this.musicHref(al.t + ' ' + al.a)} onClick={this.goLink(al.t + ' ' + al.a)} target="_blank" rel="noopener noreferrer" className="hv-fade" style={css('display:flex;align-items:center;gap:12px;padding:9px 0;border-bottom:1px solid rgba(255,255,255,.05);text-decoration:none;')}>
                      <span style={{ width: '34px', height: '34px', borderRadius: '5px', flex: '0 0 auto', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px', color: this.rgba(sel.fam, 0.9), background: 'linear-gradient(135deg,' + this.rgba(sel.fam, 0.22) + ',' + this.rgba(sel.fam, 0.05) + ')', border: '1px solid ' + this.rgba(sel.fam, 0.25) }}>◾</span>
                      <div style={css('flex:1;min-width:0;')}>
                        <div style={css("font-size:14.5px;font-weight:600;color:#f3f1ee;font-style:italic;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;")}>{al.t}</div>
                        <div style={css('font-size:11.5px;color:#969187;')}>{al.a}</div>
                      </div>
                      <span style={{ fontSize: '12px', color: curSvc.c, flex: '0 0 auto' }}>↗</span>
                    </a>
                  ))}
                </>
              )}

              <div style={css('display:flex;align-items:center;justify-content:space-between;margin:26px 0 4px;')}>
                <div style={css("font-family:var(--f);font-stretch:80%;font-weight:700;font-size:11px;letter-spacing:.07em;color:#6a665d;text-transform:uppercase;")}>Representative Tracks</div>
                <button onClick={() => this.setState({ showListen: true })} className="hv-fade" style={{ background: 'none', border: 'none', color: this.hex(sel.fam), fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>Listen ↗</button>
              </div>
              {(sel.tracks || []).map((t, i) => (
                <div key={i} style={css('padding:11px 0;border-bottom:1px solid rgba(255,255,255,.05);')}>
                  <a href={this.musicHref(t.t + ' ' + t.a)} onClick={this.goLink(t.t + ' ' + t.a)} target="_blank" rel="noopener noreferrer" className="hv-fade" style={css('display:flex;align-items:center;gap:12px;text-decoration:none;')}>
                    <span style={{ width: '34px', height: '34px', borderRadius: '50%', background: curSvc.c, color: '#0e0d0c', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: '0 0 auto', fontSize: '12px', paddingLeft: '2px' }}>▶</span>
                    <div style={css('flex:1;min-width:0;')}>
                      <div style={css('font-size:13.5px;color:#edebe8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;')}>{t.t}</div>
                      <div style={css('font-size:11.5px;color:#969187;')}>{t.a}</div>
                    </div>
                    <span style={{ ...TAG, fontSize: '10.5px', color: curSvc.c, flex: '0 0 auto' }}>{curSvc.n} ↗</span>
                  </a>
                  {t.why && <div style={css('font-size:12px;color:#8f897e;line-height:1.45;margin:7px 0 0 46px;font-style:italic;')}>{t.why}</div>}
                </div>
              ))}
              <div style={css('font-size:10.5px;color:#666158;line-height:1.5;margin-top:14px;')}>Listening links are discovery aids — representative, not a definition of lineage.</div>
              {sourceLine(sel.sources)}
            </div>
          </div>
        )}

        {/* edge detail panel */}
        {selEdge && (() => {
          const ea = this.byId[selEdge.from], eb = this.byId[selEdge.to];
          return (
            <div data-ui="" className="gxscroll gx-panel" style={panelStyle}>
              <div style={css('padding:calc(26px + var(--hd)) 26px 26px;')}>
                {mobileSheet && (
                  <button onClick={() => this.setState((p) => ({ sheetFull: !p.sheetFull } as State))} style={sheetHandleBtn}>
                    <span style={css('width:44px;height:4px;border-radius:2px;background:rgba(255,255,255,.24);')}></span>
                    <span style={css("font-family:var(--f);font-stretch:80%;font-weight:700;font-size:11px;letter-spacing:.07em;color:#9a958b;text-transform:uppercase;")}>{sheetHint}</span>
                  </button>
                )}
                <div style={css('display:flex;justify-content:space-between;align-items:center;margin-bottom:22px;')}>
                  <span style={css("font-family:var(--f);font-stretch:80%;font-weight:700;font-size:11px;letter-spacing:.07em;color:#6a665d;text-transform:uppercase;")}>Influence Relationship</span>
                  <button onClick={() => this.closePanel()} className="hv-white" aria-label="Close" style={css('background:none;border:none;color:#9a958b;font-size:18px;cursor:pointer;line-height:1;')}>✕</button>
                </div>
                <div style={css('display:flex;align-items:center;gap:11px;margin-bottom:24px;flex-wrap:wrap;')}>
                  <div style={css('display:flex;align-items:center;gap:7px;')}><span style={{ width: '11px', height: '11px', borderRadius: '50%', background: this.hex(ea.fam) }}></span><span style={css('font-size:15px;color:#edebe8;font-weight:500;')}>{ea.name}</span></div>
                  <span style={css('color:#6a665d;font-size:16px;')}>→</span>
                  <div style={css('display:flex;align-items:center;gap:7px;')}><span style={{ width: '11px', height: '11px', borderRadius: '50%', background: this.hex(eb.fam) }}></span><span style={css('font-size:15px;color:#edebe8;font-weight:500;')}>{eb.name}</span></div>
                </div>
                <div style={{ ...DISPLAY, fontSize: '30px', lineHeight: 1, color: '#f7f6f5', marginBottom: '18px' }}>{REL_LABEL[selEdge.rel]}</div>
                <div style={css('display:flex;align-items:center;justify-content:space-between;margin-bottom:7px;')}><span style={css("font-family:var(--f);font-stretch:80%;font-weight:700;font-size:11px;letter-spacing:.07em;color:#8d877b;text-transform:uppercase;")}>STRENGTH OF INFLUENCE</span><span style={css("font-variant-numeric:tabular-nums;font-size:12px;color:#edebe8;")}>{Math.round(selEdge.strength * 100)}%</span></div>
                <div style={css('height:5px;background:rgba(255,255,255,.07);border-radius:3px;overflow:hidden;margin-bottom:26px;')}><div style={{ width: Math.round(selEdge.strength * 100) + '%', height: '100%', background: 'linear-gradient(90deg,' + this.hex(ea.fam) + ',' + this.hex(eb.fam) + ')', borderRadius: '3px' }}></div></div>
                <div style={{ ...PROSE, fontSize: '16px', lineHeight: 1.5, color: '#ceccc7', textWrap: 'pretty' } as React.CSSProperties}>{selEdge.note}</div>
                {sourceLine(selEdge.sources)}
                <div style={css('display:flex;gap:10px;margin-top:28px;')}>
                  <button onClick={() => this.selectNode(selEdge.from, true)} className="hv-bg09" style={css("flex:1;font-family:var(--f);font-size:13px;padding:10px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.12);color:#d7d3cb;border-radius:10px;cursor:pointer;")}>View {ea.name}</button>
                  <button onClick={() => this.selectNode(selEdge.to, true)} className="hv-bg09" style={css("flex:1;font-family:var(--f);font-size:13px;padding:10px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.12);color:#d7d3cb;border-radius:10px;cursor:pointer;")}>View {eb.name}</button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* gear panel. On a phone the collapsed sheet shows the name and the definition; the rest is .gx-gear-more */}
        {gear && (
          <div data-ui="" className="gxscroll gx-panel gx-panel-gear" style={panelStyle}>
            <div style={css('padding:calc(26px + var(--hd)) 26px 40px;')}>
              {mobileSheet && (
                <button onClick={() => this.setState((p) => ({ sheetFull: !p.sheetFull } as State))} style={sheetHandleBtn}>
                  <span style={css('width:44px;height:4px;border-radius:2px;background:rgba(255,255,255,.24);')}></span>
                  <span style={css("font-family:var(--f);font-stretch:80%;font-weight:700;font-size:11px;letter-spacing:.07em;color:#9a958b;text-transform:uppercase;")}>{sheetHint}</span>
                </button>
              )}
              <div style={css('display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;')}>
                <span style={{ ...TAG, fontSize: '11px', color: '#9a958b' }}>{gear.kind} · {gear.when}</span>
                <button onClick={() => this.closePanel()} className="hv-white" aria-label="Close" style={css('background:none;border:none;color:#9a958b;font-size:18px;cursor:pointer;line-height:1;padding:8px;margin:-8px;')}>✕</button>
              </div>
              <h2 style={{ ...DISPLAY, fontSize: '34px', lineHeight: 1, color: '#f7f6f5', margin: '0 0 14px' }}>{gear.name}</h2>
              <div style={{ ...PROSE, fontSize: '16px', lineHeight: 1.5, color: '#ceccc7', textWrap: 'pretty' } as React.CSSProperties}>{gear.def}</div>
              <div className="gx-gear-more">
                {gear.genres.length > 0 && <div style={sectionHead}>{gear.genres.length === 1 ? 'The genre it shaped' : gear.genres.length + ' genres it shaped'}</div>}
                {gear.genres.map((l) => ({ l, g: this.byId[l.id] })).sort((a, b) => a.g.year - b.g.year).map(({ l, g }) => (
                  <button key={l.id} onClick={() => this.selectNode(l.id, false)} className="hv-bg03" style={css("display:block;width:100%;text-align:left;margin-bottom:9px;padding:11px 13px;background:none;border:1px solid rgba(255,255,255,.09);border-radius:11px;cursor:pointer;font-family:var(--f);")}>
                    <span style={css('display:flex;align-items:center;gap:9px;')}>
                      <span style={this.dot(g.fam)}></span>
                      <span style={css('flex:1;font-size:14.5px;color:#edebe8;font-weight:500;')}>{g.name}</span>
                      <span style={css('font-variant-numeric:tabular-nums;font-size:11.5px;color:#8d877b;')}>{this.fmtYear(g.year)}</span>
                    </span>
                    <span style={css('display:block;padding:6px 0 0 18px;font-size:13px;line-height:1.5;color:#aaa69d;')}>{l.note}</span>
                  </button>
                ))}
                {gear.used && (
                  <>
                    <div style={sectionHead}>Often used by the artists of</div>
                    {gear.used.map((l) => ({ l, g: this.byId[l.id], sv: atlasData.gearSurvey[l.id] })).map(({ l, g, sv }) => (
                      <div key={l.id} className="gx-used-card" style={gearCard}>
                        <button onClick={() => this.selectNode(l.id, false)} className="hv-bg03" style={css('display:flex;align-items:center;gap:9px;width:100%;text-align:left;padding:11px 13px 6px;background:none;border:none;border-radius:11px;cursor:pointer;font-family:var(--f);')}>
                          <span style={this.dot(g.fam)}></span>
                          <span style={css('flex:1;font-size:14.5px;color:#edebe8;font-weight:500;')}>{g.name}</span>
                          <span style={css('font-variant-numeric:tabular-nums;font-size:11.5px;color:#8d877b;')}>{this.fmtYear(g.year)}</span>
                        </button>
                        <div style={css('padding:0 13px 11px 31px;font-size:13px;line-height:1.5;color:#aaa69d;')}>
                          {l.by.length} of the {sv.artists.length} artists checked used it, against {l.elsewhere || 'none'} of {sv.elsewhere.of} {sv.elsewhere.what}.
                          <div style={css('margin-top:5px;line-height:1.9;')}>
                            {l.by.map((b, i) => <React.Fragment key={b.a}>{i > 0 ? ' · ' : ''}<a href={b.u} title={b.t} target="_blank" rel="noopener noreferrer" className="hv-white" style={css('color:#b3ada2;text-decoration:underline;text-underline-offset:2px;')}>{b.a}</a></React.Fragment>)}
                          </div>
                        </div>
                      </div>
                    ))}
                    <div style={css('font-size:12px;line-height:1.5;color:#8d877b;')}>A count from interviews and rig diagrams, not a claim that it shaped the sound. Each name opens its source.</div>
                  </>
                )}
                {this.relatives(gear).map((m) => (
                  <div key={m.maker} className="gx-maker" data-maker={m.maker}>
                    <div style={{ ...sectionHead, margin: '26px 0 11px' }}>More from {m.maker} · tap to explore</div>
                    {m.groups.map((g, i) => (
                      <div key={g.label} style={{ marginTop: i ? '12px' : 0 }}>
                        {g.label && <div className="gx-gear-kind" style={css('font-size:12px;color:#9a958b;margin-bottom:6px;')}>{g.label}</div>}
                        <div style={css('display:flex;flex-wrap:wrap;gap:8px;')}>
                          {g.list.map((x) => <button key={x.id} data-gear={x.id} onClick={() => this.selectGear(x.id)} className="hv-bg09" style={gearChip}>{x.name}</button>)}
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
                {sourceLine([...gear.sources, ...gear.genres.flatMap((l) => l.sources)])}
              </div>
            </div>
          </div>
        )}

        {/* listen modal */}
        {s.showListen && sel && (
          <div data-ui="" onClick={() => this.setState({ showListen: false })} style={css('position:absolute;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;background:rgba(6,6,5,.72);')}>
            <div onClick={(e) => e.stopPropagation()} className="gxscroll" style={css('width:min(470px,90vw);max-height:84vh;overflow-y:auto;background:#191816;border:1px solid rgba(255,255,255,.12);border-radius:20px;padding:28px;box-shadow:0 40px 110px rgba(0,0,0,.6);')}>
              <div style={css('display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:6px;')}>
                <div style={css("font-family:var(--f);font-stretch:80%;font-weight:700;font-size:11px;letter-spacing:.07em;color:#6a665d;text-transform:uppercase;")}>Representative Listening</div>
                <button onClick={() => this.setState({ showListen: false })} className="hv-white" aria-label="Close" style={css('background:none;border:none;color:#9a958b;font-size:18px;cursor:pointer;line-height:1;margin-top:-4px;')}>✕</button>
              </div>
              <div style={{ ...DISPLAY, fontSize: '32px', lineHeight: 1, color: '#f7f6f5', marginBottom: '14px' }}>{sel.name}</div>
              <div style={css('display:flex;align-items:center;gap:6px;margin-bottom:18px;flex-wrap:wrap;')}>{svcPicker}</div>
              <a href={this.musicHref(plq)} onClick={this.goLink(plq)} target="_blank" rel="noopener noreferrer" className="hv-border35" style={{ borderRadius: '14px', padding: '20px', background: 'linear-gradient(135deg, ' + curSvc.tint + ', rgba(255,255,255,.02)), repeating-linear-gradient(45deg, rgba(255,255,255,.025) 0 10px, transparent 10px 20px)', border: '1px solid rgba(255,255,255,.09)', display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '20px', textDecoration: 'none' }}>
                <div style={{ width: '46px', height: '46px', borderRadius: '50%', background: curSvc.c, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: '0 0 auto', color: '#0e0d0c', fontSize: '18px', paddingLeft: '2px' }}>▶</div>
                <div style={css('flex:1;')}><div style={css('font-size:14px;color:#edebe8;font-weight:600;')}>Open the {sel.name} playlist</div><div style={{ fontSize: '12px', color: curSvc.c, marginTop: '3px' }}>Search on {curSvc.n} ↗</div></div>
              </a>
              {(sel.tracks || []).map((t, i) => (
                <a key={i} href={this.musicHref(t.t + ' ' + t.a)} onClick={this.goLink(t.t + ' ' + t.a)} target="_blank" rel="noopener noreferrer" className="hv-fade" style={css('display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid rgba(255,255,255,.05);text-decoration:none;')}>
                  <span style={css("font-variant-numeric:tabular-nums;font-size:11px;color:#666158;width:18px;flex:0 0 auto;")}>{(i + 1 < 10 ? '0' : '') + (i + 1)}</span>
                  <div style={css('flex:1;min-width:0;')}><div style={css('font-size:13.5px;color:#edebe8;')}>{t.t}</div><div style={css('font-size:11.5px;color:#969187;')}>{t.a}</div></div>
                  <span style={{ color: curSvc.c, fontSize: '11px', flex: '0 0 auto' }}>↗</span>
                </a>
              ))}
            </div>
          </div>
        )}

      </div>
    );
  }
}
