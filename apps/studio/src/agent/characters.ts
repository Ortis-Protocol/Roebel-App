// The illustrated agent characters, client side. Names, roles and colours mirror the server catalog
// (apps/web/src/lib/chat/agent/characters.ts); artwork is built by scripts/build-agent-art.cjs. Small images
// ship in the bundle (tile 256², figure 720 px tall); the 1600 px figure and the share card come from the site.
import { t } from '../i18n';
import { API_BASE } from '../live-room/config';

import wolkeTile from '../assets/agents/wolke-tile.webp';
import wolkeFigure from '../assets/agents/wolke-full.webp';
import pilziTile from '../assets/agents/pilzi-tile.webp';
import pilziFigure from '../assets/agents/pilzi-full.webp';
import fritzTile from '../assets/agents/fritz-tile.webp';
import fritzFigure from '../assets/agents/fritz-full.webp';
import lumiTile from '../assets/agents/lumi-tile.webp';
import lumiFigure from '../assets/agents/lumi-full.webp';
import eikoTile from '../assets/agents/eiko-tile.webp';
import eikoFigure from '../assets/agents/eiko-full.webp';
import liloTile from '../assets/agents/lilo-tile.webp';
import liloFigure from '../assets/agents/lilo-full.webp';
import olliTile from '../assets/agents/olli-tile.webp';
import olliFigure from '../assets/agents/olli-full.webp';
import ottoTile from '../assets/agents/otto-tile.webp';
import ottoFigure from '../assets/agents/otto-full.webp';
import idaTile from '../assets/agents/ida-tile.webp';
import idaFigure from '../assets/agents/ida-full.webp';
import stineTile from '../assets/agents/stine-tile.webp';
import stineFigure from '../assets/agents/stine-full.webp';
import mariTile from '../assets/agents/mari-tile.webp';
import mariFigure from '../assets/agents/mari-full.webp';
import klaasTile from '../assets/agents/klaas-tile.webp';
import klaasFigure from '../assets/agents/klaas-full.webp';
import einarTile from '../assets/agents/einar-tile.webp';
import einarFigure from '../assets/agents/einar-full.webp';
import brunoTile from '../assets/agents/bruno-tile.webp';
import brunoFigure from '../assets/agents/bruno-full.webp';
import miaTile from '../assets/agents/mia-tile.webp';
import miaFigure from '../assets/agents/mia-full.webp';
import fieteTile from '../assets/agents/fiete-tile.webp';
import fieteFigure from '../assets/agents/fiete-full.webp';
import hanneTile from '../assets/agents/hanne-tile.webp';
import hanneFigure from '../assets/agents/hanne-full.webp';
import knutTile from '../assets/agents/knut-tile.webp';
import knutFigure from '../assets/agents/knut-full.webp';
import pepeTile from '../assets/agents/pepe-tile.webp';
import pepeFigure from '../assets/agents/pepe-full.webp';
import rosaTile from '../assets/agents/rosa-tile.webp';
import rosaFigure from '../assets/agents/rosa-full.webp';
import emilTile from '../assets/agents/emil-tile.webp';
import emilFigure from '../assets/agents/emil-full.webp';
import belaTile from '../assets/agents/bela-tile.webp';
import belaFigure from '../assets/agents/bela-full.webp';
import gretaTile from '../assets/agents/greta-tile.webp';
import gretaFigure from '../assets/agents/greta-full.webp';

const ART: Record<string, [string, string]> = {
  wolke: [wolkeTile, wolkeFigure],
  pilzi: [pilziTile, pilziFigure],
  fritz: [fritzTile, fritzFigure],
  lumi: [lumiTile, lumiFigure],
  eiko: [eikoTile, eikoFigure],
  lilo: [liloTile, liloFigure],
  olli: [olliTile, olliFigure],
  otto: [ottoTile, ottoFigure],
  ida: [idaTile, idaFigure],
  stine: [stineTile, stineFigure],
  mari: [mariTile, mariFigure],
  klaas: [klaasTile, klaasFigure],
  einar: [einarTile, einarFigure],
  bruno: [brunoTile, brunoFigure],
  mia: [miaTile, miaFigure],
  fiete: [fieteTile, fieteFigure],
  hanne: [hanneTile, hanneFigure],
  knut: [knutTile, knutFigure],
  pepe: [pepeTile, pepeFigure],
  rosa: [rosaTile, rosaFigure],
  emil: [emilTile, emilFigure],
  bela: [belaTile, belaFigure],
  greta: [gretaTile, gretaFigure],
};

export interface Character {
  id: string;
  name: string;
  species: string;
  feminine: boolean;
  role: string;
  tagline: string;
  personality: string;
  color: string;
  tile: string;
  figure: string;
  /** 1600 px figure on the website (Ansehen, share card). */
  large: string;
}

type Base = Omit<Character, 'tile' | 'figure' | 'large'>;

const BASE: Base[] = [
  { id: 'wolke', name: 'Wolke', species: 'das Schaf', feminine: true, role: 'Termine und Kalender', tagline: 'Sorgt dafür, dass alle pünktlich sind.', personality: 'gruendlich', color: '#A9C79F' },
  { id: 'pilzi', name: 'Pilzi', species: 'der Fliegenpilz', feminine: true, role: 'Vereine und Gemeinschaft', tagline: 'Zeigt, was im Ort gerade wächst.', personality: 'herzlich', color: '#CFE3BE' },
  { id: 'fritz', name: 'Fritz', species: 'der Findling', feminine: false, role: 'Archiv und Gedächtnis', tagline: 'Vergisst nie etwas.', personality: 'gruendlich', color: '#CFE0E4' },
  { id: 'lumi', name: 'Lumi', species: 'das Glühwürmchen', feminine: true, role: 'Benachrichtigungen und die Nacht', tagline: 'Leuchtet auf, wenn etwas Wichtiges passiert.', personality: 'direkt', color: '#E6E9C4' },
  { id: 'eiko', name: 'Eiko', species: 'die Eichel', feminine: false, role: 'Sparen und Finanzen', tagline: 'Behält jeden Cent im Blick.', personality: 'gruendlich', color: '#F0D79B' },
  { id: 'lilo', name: 'Lilo', species: 'der Seerosenfrosch', feminine: true, role: 'den See, das Wetter und die Badestellen', tagline: 'Weiß, wann das Wasser warm genug ist.', personality: 'locker', color: '#F5D6E0' },
  { id: 'olli', name: 'Olli', species: 'der Fischadler', feminine: false, role: 'Nachrichten und lokale Neuigkeiten', tagline: 'Sieht alles von oben.', personality: 'direkt', color: '#C7D2EE' },
  { id: 'otto', name: 'Otto', species: 'der Otter', feminine: false, role: 'den Marktplatz und lokale Geschäfte', tagline: 'Kennt jeden Laden am Markt.', personality: 'locker', color: '#AFD6D2' },
  { id: 'ida', name: 'Ida', species: 'die Igelin', feminine: true, role: 'Nachbarschaftshilfe und Fürsorge', tagline: 'Hat immer ein offenes Ohr.', personality: 'herzlich', color: '#CDB9DE' },
  { id: 'stine', name: 'Stine', species: 'die Störchin', feminine: true, role: 'Post und Zustellung', tagline: 'Bringt alles sicher ans Ziel.', personality: 'standard', color: '#F2CBB5' },
  { id: 'mari', name: 'Mari', species: 'die Maräne', feminine: true, role: 'Tourismus und Ausflüge', tagline: 'Kennt jede Ecke am See.', personality: 'herzlich', color: '#F6D3A6' },
  { id: 'klaas', name: 'Klaas', species: 'der Klabautermann', feminine: false, role: 'Nachtwache und Sicherheit', tagline: 'Hält Wache, wenn alle schlafen.', personality: 'direkt', color: '#D8C8A8' },
  { id: 'einar', name: 'Einar', species: 'der Angelroboter', feminine: false, role: 'Technik, Reparaturen und Geräte', tagline: 'Repariert fast alles – und angelt in der Pause.', personality: 'locker', color: '#D5DDC3' },
  // Flat storybook family (2026-12).
  { id: 'bruno', name: 'Bruno', species: 'der Bär', feminine: false, role: 'Kochen und Rezepte', tagline: 'Macht aus Resten ein Festessen.', personality: 'herzlich', color: '#F3DDB0' },
  { id: 'mia', name: 'Mia', species: 'die Katze', feminine: true, role: 'Einkauf und Haushalt', tagline: 'Vergisst nie, was im Kühlschrank fehlt.', personality: 'direkt', color: '#F7CFB4' },
  { id: 'fiete', name: 'Fiete', species: 'der Fuchs', feminine: false, role: 'Texte und Ideen', tagline: 'Findet immer das passende Wort.', personality: 'locker', color: '#C9D9E8' },
  { id: 'hanne', name: 'Hanne', species: 'die Häsin', feminine: true, role: 'Sport und Bewegung', tagline: 'Läuft schon mal vor.', personality: 'direkt', color: '#CFE6DA' },
  { id: 'knut', name: 'Knut', species: 'der Dachs', feminine: false, role: 'Garten und Handwerk', tagline: 'Weiß, wann gesät und wann gesägt wird.', personality: 'gruendlich', color: '#DCE5B8' },
  { id: 'pepe', name: 'Pepe', species: 'das Wasserschwein', feminine: false, role: 'Pausen und Wohlbefinden', tagline: 'Hat es nie eilig.', personality: 'locker', color: '#DDD3EE' },
  { id: 'rosa', name: 'Rosa', species: 'das Reh', feminine: true, role: 'Familie und Kinder', tagline: 'Hat für jeden Regentag eine Idee.', personality: 'herzlich', color: '#F3D3D3' },
  { id: 'emil', name: 'Emil', species: 'der Waschbär', feminine: false, role: 'Recherche und knifflige Fragen', tagline: 'Findet, was andere übersehen.', personality: 'gruendlich', color: '#D3DDCB' },
  { id: 'bela', name: 'Bela', species: 'der Biber', feminine: false, role: 'Projekte und Baustellen', tagline: 'Baut Stück für Stück, bis es hält.', personality: 'gruendlich', color: '#BFDDE6' },
  { id: 'greta', name: 'Greta', species: 'die Kranichdame', feminine: true, role: 'Reisen und Fahrpläne', tagline: 'Kennt den Weg und die Abfahrtszeit.', personality: 'standard', color: '#F5E3A8' },
];

export const CHARACTERS: Character[] = BASE.map((c) => ({
  ...c,
  tile: ART[c.id][0],
  figure: ART[c.id][1],
  large: `${API_BASE}/agents/${c.id}/full.webp`,
}));

export function characterById(id: string | null | undefined): Character | null {
  return id ? CHARACTERS.find((c) => c.id === id) ?? null : null;
}

export function roleLine(c: Character): string {
  return t(c.feminine ? 'Agentin für {role}' : 'Agent für {role}', { role: t(c.role) });
}

/** Public page with a link preview, for "Teilen". */
export function shareUrl(c: Character, name: string): string {
  const n = name.trim() && name.trim() !== c.name ? `?name=${encodeURIComponent(name.trim())}` : '';
  return `${API_BASE}/ortis/agent/${c.id}${n}`;
}

/** Mecky's colour on the share and view screens (the default assistant has no character). */
export const MECKY_COLOR = '#BFD6EC';

/**
 * House artwork on the website (`https://www.roebel.app/agents/<id>/tile.webp`, carried by preset bots): the
 * character it belongs to, 'mecky', or null for any other picture (an own upload).
 */
export function houseArt(url: string | null | undefined): Character | 'mecky' | null {
  const m = /^https:\/\/(?:www\.)?roebel\.app\/agents\/([a-z0-9-]+)\//i.exec(url ?? '');
  if (!m) return null;
  const id = m[1].toLowerCase();
  return id === 'mecky' ? 'mecky' : characterById(id);
}

/** What an agent looks like, by the picture rule: own picture → character → Mecky → initial. */
export type AgentPicture =
  | { kind: 'image'; url: string }
  | { kind: 'character'; character: Character }
  | { kind: 'mecky' }
  | { kind: 'initial' };

/**
 * The picture rule for any bot: `imageUrl` → the character → Mecky's picture for Mecky → the initial. House
 * artwork of a preset resolves to the bundled art (works offline, no second download).
 */
export function agentPicture(a: { imageUrl?: string | null; characterId?: string | null; mecky?: boolean }): AgentPicture {
  const house = houseArt(a.imageUrl);
  if (house === 'mecky') return { kind: 'mecky' };
  if (house) return { kind: 'character', character: house };
  if (a.imageUrl) return { kind: 'image', url: a.imageUrl };
  const c = characterById(a.characterId);
  if (c) return { kind: 'character', character: c };
  return a.mecky ? { kind: 'mecky' } : { kind: 'initial' };
}

/** Background behind an own picture on the view and share screens (warm stone, like the interface). */
export const PICTURE_COLOR = '#E4E1DA';
