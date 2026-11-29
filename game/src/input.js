// Keyboard and mouse: A/D or arrows to walk, W/Space/Up to jump, hold left button to mine,
// right button to place, 1-3 to choose a block, H to show or hide the field notes, and
// Enter/Space/R to start or restart. The canvas is letterboxed by CSS, so pointer positions are
// converted back into view pixels here.

import { HOTBAR, VIEW } from './config.js';

export function createInput(canvas) {
  const keys = new Set();
  const mouse = { x: VIEW.width / 2, y: VIEW.height / 2 };
  let mineHeld = false;
  let jumpQueued = false;
  let confirmQueued = false;
  let restartQueued = false;
  let placeQueued = false;
  let hintQueued = false;
  let slotQueued = -1;

  function toView(event) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    mouse.x = ((event.clientX - rect.left) / rect.width) * VIEW.width;
    mouse.y = ((event.clientY - rect.top) / rect.height) * VIEW.height;
  }

  window.addEventListener('keydown', (event) => {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
    if (event.repeat) return;
    keys.add(event.code);
    if (event.code === 'Space' || event.code === 'ArrowUp' || event.code === 'KeyW') jumpQueued = true;
    if (event.code === 'Enter' || event.code === 'NumpadEnter') confirmQueued = true;
    if (event.code === 'KeyR') restartQueued = true;
    if (event.code === 'KeyH') hintQueued = true;
    const digit = /^Digit([1-9])$/.exec(event.code);
    if (digit && Number(digit[1]) <= HOTBAR.length) slotQueued = Number(digit[1]) - 1;
  });
  window.addEventListener('keyup', (event) => keys.delete(event.code));
  window.addEventListener('blur', () => {
    keys.clear();
    mineHeld = false;
  });

  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('mousemove', toView);
  canvas.addEventListener('mousedown', (event) => {
    toView(event);
    if (event.button === 0) {
      mineHeld = true;
      confirmQueued = true;
      jumpQueued = false;
    } else if (event.button === 2) {
      placeQueued = true;
    }
  });
  window.addEventListener('mouseup', (event) => {
    if (event.button === 0) mineHeld = false;
  });

  return {
    mouse,
    mineHeld,
    move() {
      const left = keys.has('KeyA') || keys.has('ArrowLeft');
      const right = keys.has('KeyD') || keys.has('ArrowRight');
      return (right ? 1 : 0) - (left ? 1 : 0);
    },
    takeJump() {
      const pressed = jumpQueued;
      jumpQueued = false;
      return pressed;
    },
    takeConfirm() {
      const pressed = confirmQueued;
      confirmQueued = false;
      return pressed;
    },
    takeRestart() {
      const pressed = restartQueued;
      restartQueued = false;
      return pressed;
    },
    takeHintToggle() {
      const pressed = hintQueued;
      hintQueued = false;
      return pressed;
    },
    takeSlot() {
      const slot = slotQueued;
      slotQueued = -1;
      return slot;
    },
    takePlace() {
      const pressed = placeQueued;
      placeQueued = false;
      return pressed;
    },
    isMining() {
      return mineHeld;
    },
  };
}
