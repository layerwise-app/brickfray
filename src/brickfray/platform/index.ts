/** Which storefront this build is for, fixed at build time (VITE_PLATFORM); every CrazyGames path is gated on it. */
export const onCrazyGames = import.meta.env.VITE_PLATFORM === 'crazygames';

/** CrazyGames forbids Esc (it leaves their fullscreen), so their build has its own key for the pause menu. */
export const PAUSE_KEY = onCrazyGames ? 'KeyP' : null;
