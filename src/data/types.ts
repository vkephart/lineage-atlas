/** Data model for the Lineage Atlas. The JSON files under data/ must conform to these types. */

export type FamilyId =
  | 'soul'
  | 'rock'
  | 'metal'
  | 'gaze'
  | 'jazz'
  | 'electronic'
  | 'roots'
  | 'hiphop'
  | 'global';

export type Role = 'foundational' | 'branch' | 'classic' | 'hybrid' | 'revival' | 'rising';

export type Rel = 'origin' | 'stylistic' | 'production' | 'scene' | 'revival' | 'bridge';

export interface Family {
  id: FamilyId;
  /** Long label shown in the detail panel and legend tooltip */
  label: string;
  /** Short label used for the rotated row label and legend row */
  short: string;
  /** Hex colour */
  color: string;
  /** "r,g,b" triplet used to build rgba() strings */
  rgb: string;
  /** Authored vertical centre of the family row in world px (the app adds spacing on top) */
  y: number;
}

export interface Trait {
  k: string;
  v: string;
}

export interface Track {
  t: string;
  a: string;
  why?: string;
}

export interface Album {
  t: string;
  a: string;
}

/** Where a fact comes from. `npm run validate` checks the shape, `scripts/check-sources.mjs` that the passage is on the page. */
export interface Source {
  /** Publication and page, as shown in the panel */
  t: string;
  /** Address, https */
  u: string;
  /** The passage that backs the fact, word for word (" ... " skips a stretch). Not shown. */
  q: string;
}

export interface Genre {
  id: string;
  name: string;
  fam: FamilyId;
  /** Secondary family for hybrid nodes */
  fam2?: FamilyId;
  /** Year of emergence; negative = BCE */
  year: number;
  role: Role;
  /** Vertical offset from the family row centre, in world px. The layout declutter pass may nudge it. */
  yOff?: number;
  /** Famous beyond its link count: its name is placed ahead of similarly connected genres when the map is far out. */
  wellKnown?: boolean;
  /** Alternate names, "·"-separated, searchable */
  aka?: string;
  def: string;
  traits: Trait[];
  why: string;
  artists: string[];
  albums: Album[];
  tracks: Track[];
  tempo?: string;
  tempoNote?: string;
  sources?: Source[];
}

export interface Edge {
  from: string;
  to: string;
  rel: Rel;
  /** 0–1 */
  strength: number;
  note: string;
  sources?: Source[];
}

export interface JourneyStep {
  id: string;
  text: string;
}

export interface Journey {
  id: string;
  title: string;
  subtitle: string;
  steps: JourneyStep[];
}

/** Artist name → genre ids, most specific first; later ids are parents / roll-ups. */
export type ArtistIndex = Record<string, string[]>;

/** What gear is, as shown on its page, in the order a genre's panel lists it. 'Guitar' takes in basses and steels. */
export const GEAR_KINDS = ['Guitar', 'Amplifier', 'Pedal', 'Effect', 'Microphone', 'Studio gear', 'Keyboard', 'Synthesizer', 'Drum machine', 'Sampler', 'Software', 'Instrument', 'Technique'] as const;
export type GearKind = typeof GEAR_KINDS[number];

/** An instrument, machine, piece of software or technique, and the genres it shaped. Kept apart from the edges: it
 *  has no place on the map and does not count towards a genre's size, name rank or seat. */
export interface Gear {
  id: string;
  name: string;
  /** Alternate names, "·"-separated, searchable */
  aka?: string;
  kind: GearKind;
  /** Who makes it: several for a record that covers more than one maker's gear, none for a general type (fuzz, banjo) */
  maker: string[];
  /** The maker's own family of models it belongs to, where the atlas has two or more of them: "Offset guitars" */
  line?: string;
  /** Free text, since some have a release year and others only a century: "1980", "17th century" */
  when: string;
  def: string;
  sources: Source[];
  /** Genres whose sound it shaped, each on the word of a page that says so ("Key Gear") */
  genres: { id: string; note: string; sources: Source[] }[];
  /** Genres whose artists often use it, by count (data/gear-survey.json), where no page says it shaped the sound */
  used?: GearUse[];
}

/** `by`: the surveyed artists who use it, each with the passage (`q`) or the picture (`pic`: what it shows) that says
 *  so. `elsewhere`: how many of the survey's other artists do. */
export interface GearUse {
  id: string;
  by: { a: string; t: string; u: string; q?: string; pic?: string }[];
  elsewhere: number;
}

/** Genre id → the artists whose gear was looked up, and what they are compared with: how many, who they are in a few
 *  words (shown on the gear's page), how they were counted and, where recorded, their names and who was left out. */
export type GearSurvey = Record<string, { artists: string[]; elsewhere: { of: number; what: string; how: string; artists?: string[]; leftOut?: string[] } }>;

/** `notSearched`: the genres from before gear was part of adding one (December 2026) whose gear has not been looked for; the
 *  list only gets shorter. `genres`: genre id → what was found when its gear was looked for. `on`: the day the genre itself was searched (left out where
 *  gear only reached it from a search for a piece). `leftOut`: pieces looked at and not filed, and why, so they are not
 *  proposed again. `note`: whatever else the next search should know; needed where no gear was filed. Not shown on the site. */
export interface GearReview {
  notSearched: string[];
  genres: Record<string, { on?: string; leftOut?: { gear: string; why: string; count?: string }[]; note?: string }>;
}

/** Every genre and gear id ever published (data/ids.json). They are web addresses (#/genre/shoegaze, #/gear/jazzmaster)
 *  and what anything outside the atlas links to, so an id is never renamed or given to something else. One that has to go
 *  moves to `retired`, with the id that takes its place, or null. */
export interface IdLedger {
  genres: string[];
  gear: string[];
  retired: { genres: Record<string, string | null>; gear: Record<string, string | null> };
}

export interface AtlasData {
  families: Family[];
  genres: Genre[];
  edges: Edge[];
  journeys: Journey[];
  artistIndex: ArtistIndex;
  gear: Gear[];
  gearSurvey: GearSurvey;
  retired: IdLedger['retired'];
}
