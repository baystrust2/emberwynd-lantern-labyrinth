// Keyboard and mouse input. Held keys give a steering direction (WASD and arrows both work);
// one-shot presses (confirm, pause, lantern flash, bomb, mute, help) are queued as flags and
// taken once by the loop, so a press between frames is never lost. Mouse clicks are reported
// in logical 1280x720 coordinates for click-to-move and panel buttons.

export const ACT = { CONFIRM: 1, PAUSE: 2, FLASH: 4, BOMB: 8, MUTE: 16, HELP: 32, RESTART: 64, BACK: 128 };

const DIR_KEYS = { ArrowUp: 0, KeyW: 0, ArrowRight: 1, KeyD: 1, ArrowDown: 2, KeyS: 2, ArrowLeft: 3, KeyA: 3 };

export function createInput(canvas, field) {
  const held = new Set();
  let actions = 0;
  let click = null;

  window.addEventListener('keydown', (event) => {
    if (event.code in DIR_KEYS) { held.add(DIR_KEYS[event.code]); event.preventDefault(); return; }
    if (event.repeat) return;
    if (event.code === 'Space') actions |= ACT.FLASH;
    else if (event.code === 'Enter') actions |= ACT.CONFIRM;
    else if (event.code === 'KeyP' || event.code === 'Escape') actions |= ACT.PAUSE;
    else if (event.code === 'KeyB') actions |= ACT.BOMB;
    else if (event.code === 'KeyM') actions |= ACT.MUTE;
    else if (event.code === 'KeyH') actions |= ACT.HELP;
    else if (event.code === 'KeyR') actions |= ACT.RESTART;
    else if (event.code === 'KeyL') actions |= ACT.BACK;
    else return;
    event.preventDefault();
  });
  window.addEventListener('keyup', (event) => {
    if (event.code in DIR_KEYS) held.delete(DIR_KEYS[event.code]);
  });
  window.addEventListener('blur', () => held.clear());
  canvas.addEventListener('pointerdown', (event) => {
    const rect = canvas.getBoundingClientRect();
    click = {
      x: ((event.clientX - rect.left) / rect.width) * field.width,
      y: ((event.clientY - rect.top) / rect.height) * field.height,
    };
    actions |= ACT.CONFIRM;
  });

  return {
    /** Held direction 0..3 (N,E,S,W), last pressed wins; -1 for none. */
    direction() {
      let dir = -1;
      for (const d of held) dir = d;
      return dir;
    },
    takeActions() { const a = actions; actions = 0; return a; },
    takeClick() { const c = click; click = null; return c; },
  };
}
