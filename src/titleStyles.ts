/**
 * Title cards: the head of a genre's detail panel is set in a typographic treatment borrowed from that genre's own
 * print culture (handbills, sleeves, flyers, zines). The card is decoration only; nothing else in the UI changes.
 *
 * A genre takes its family's default style unless it is listed under another style in BY_STYLE. The looks themselves
 * are CSS, in the "title cards" section of atlas.css (`.gx-card-<style>`). `npm run validate` fails when an id listed
 * here is not a genre.
 */
import type { FamilyId } from './data/types';

export type TitleStyle =
  | 'gig'        // heavy condensed capitals on a block of the family colour: the default rock poster
  | 'handbill'   // wood-type slab on cream: pre-war and 1950s show bills
  | 'groove'     // fat 1970s italic with an offset shadow
  | 'psych'      // the same face, melted
  | 'punk'       // cut-out strips, zine style
  | 'metal'      // blackletter
  | 'haze'       // light lower case dissolving into a colour wash
  | 'stark'      // small, widely spaced capitals and a lot of empty space
  | 'jazz'       // black italic Didone on a colour block
  | 'classical'  // inscriptional capitals between rules
  | 'air'        // hairline wide lower case
  | 'rave'       // extended heavy capitals over a flyer grid
  | 'neon'       // glowing italic outline
  | 'western'    // Clarendon capitals between rules
  | 'hiphop'     // heavy italic with a hard drop shadow
  | 'showcard';  // sign-painter capitals on a colour block

export const FAMILY_STYLE: Record<FamilyId, TitleStyle> = {
  soul: 'groove', rock: 'gig', metal: 'metal', gaze: 'stark', jazz: 'jazz',
  electronic: 'rave', roots: 'western', hiphop: 'hiphop', global: 'showcard',
};

/** Genre ids (space separated) that depart from their family's default. */
export const BY_STYLE: Partial<Record<TitleStyle, string>> = {
  handbill: 'flamenco surfrock spirituals blues gospel delta boogie rnb chicago doowop rocknroll rockabilly psychobilly tradpop ragtime noladixie stride swing chanson',
  groove: 'funkrock jazzfunk afrofunk glamrock bubblegum sunshinepop softrock yachtrock nuyacht frenchtouch protohouse contempornb altrnb yeye',
  psych: 'goatrance psytrance psybient psych acidrock heavypsych heavypsychrevival psychrevival freakfolk psychfolk spacerock canterbury psychsoul psychfunk neopsych krautrock stonerrock desertrock latinpsych japanesepsych anatolian zamrock afrorock',
  punk: 'plunderphonics dancepunk garage protopunk punk ozpubpunk nowave hardcore emocore posthardcore skatepunk skapunk poppunk screamo desertpunk grunge noiserock mathcore twotone',
  haze: 'dreampop ethereal shoegaze nugaze zoomergaze countrygaze slowcore noisepop lofi chillwave hypnagogic bedroompop grungegaze postrock ambientpostrock lofihiphop triphop cloudrap',
  stark: 'altdance industrialrock hauntology nouvellechanson',
  classical: 'ancientgreek plainchant renpoly opera classical modernclassical filmscore baroquepop canzone',
  air: 'concrete electroacoustic experimental minimalism drone newage ambient darkambient ambientjazz glitch computermusic kosmische ambienttechno dubtechno minimaltechno microhouse hindustani',
  jazz: 'ethiojazz bossanova',
  neon: 'synthpop newwave indiedance skinnytie indietronica altpop sophistipop futurefunk italodisco eurodance handsup electroclash electroclashrevival electropop synthwave vaporwave hyperpop y2kdance citypop kpop',
  western: 'southernrock heartland folkrock norteno corridostumbados',
  gig: 'glammetal',
  rave: 'newrave',
};

const OVERRIDE: Record<string, TitleStyle> = {};
(Object.keys(BY_STYLE) as TitleStyle[]).forEach((style) => { BY_STYLE[style]!.split(/\s+/).filter(Boolean).forEach((id) => { OVERRIDE[id] = style; }); });

export function titleStyle(g: { id: string; fam: FamilyId }): TitleStyle {
  return OVERRIDE[g.id] || FAMILY_STYLE[g.fam];
}

/** Long names are set smaller so they hold to two or three lines in the 356px panel. Multiplies the style's base size. */
export function titleScale(name: string): number {
  const longest = Math.max(...name.split(/[\s/]+/).map((w) => w.length));
  const byLength = name.length <= 9 ? 1 : name.length <= 14 ? 0.84 : name.length <= 20 ? 0.7 : name.length <= 27 ? 0.6 : 0.52;
  return Math.min(byLength, longest <= 9 ? 1 : longest <= 11 ? 0.82 : 0.68);
}
