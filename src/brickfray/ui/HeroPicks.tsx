import { CHARACTER_IDS, ROSTER } from '../characters/roster';
import type { CharacterId } from '../characters/types';
import type { Game } from '../game/game';
import { useApp } from './App';
import { heroTile } from './hero-tile';
import './menu.css';

/** The hero tiles, the main menu's and the room's: a portrait on each hero's colours, the chosen one ringed. */
export function HeroPicks({ character, onPick }: { character: CharacterId; onPick: (id: CharacterId) => void }) {
  const app = useApp();
  return CHARACTER_IDS.map((id) => (
    <button key={id} onClick={() => onPick(id)} aria-pressed={id === character} className='bf-menu-pick'>
      <span className='bf-menu-thumb' style={{ background: heroTile(id) }}>
        {app.portraits[id] && <img src={app.portraits[id]} alt='' draggable={false} />}
      </span>
      <span className='bf-menu-pick-name'>{ROSTER[id].name}</span>
    </button>
  ));
}

/** Makes a pick the saved hero, the menu's figure and the room's seat. */
export function pickHero(game: Game, id: CharacterId) {
  game.audio.play('uiHover', { volume: 0.6 });
  // The figure changes once the tile has redrawn, so building a figure not built yet cannot hold the pick back.
  requestAnimationFrame(() => setTimeout(() => game.setCharacter(id)));
}
