// Boot and the one loop: input is read once a frame, the run advances in fixed 1/60 s steps, and
// the renderer paints what is there. Enter starts, R restarts, H toggles the first-run field notes,
// and ?shot=... stages a screenshot scene instead of running the loop.

import { STEP, VIEW } from './config.js';
import {
  beginRun, createGame, currentHint, MODE_LOSE, MODE_PLAY, MODE_TITLE, MODE_WIN, stepGame,
  tileUnderMouse, updateTarget,
} from './game.js';
import { createInput } from './input.js';
import { createRenderer } from './render.js';
import { stageShot } from './shots.js';
import { createSound } from './sound.js';

const MAX_FRAME = 0.25;
const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const game = createGame(seed);
const renderer = createRenderer(canvas);
/** A handle for the screenshot tool and for inspecting a run from the console. */
window.bloomdeep = game;

/** Screenshot mode: stage a scene, paint it a few frames, then flag it ready. */
function runShot(name) {
  stageShot(name, game);
  const mouse = name === 'cover' || name === 'play' ? { x: VIEW.width * 0.62, y: VIEW.height * 0.52 } : null;
  let painted = 0;
  function paint() {
    updateTarget(game, mouse);
    renderer.draw(game, mouse);
    painted += 1;
    if (painted < 3) {
      requestAnimationFrame(paint);
    } else {
      window.__shotReady = true;
      document.body.dataset.shotReady = '1';
    }
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  const play = createSound();
  game.sound = play;
  const unlock = () => play.unlock();
  window.addEventListener('keydown', unlock, { once: true });
  window.addEventListener('pointerdown', unlock, { once: true });

  let accumulator = 0;
  let last = performance.now();

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;

    const confirm = input.takeConfirm();
    const restart = input.takeRestart();
    const mode = game.run.mode;
    if (mode === MODE_TITLE && confirm) beginRun(game);
    else if ((mode === MODE_WIN || mode === MODE_LOSE) && (confirm || restart)) beginRun(game);
    else if (mode === MODE_PLAY && restart) beginRun(game);

    const slot = input.takeSlot();
    if (slot >= 0) game.selected = slot;

    // H is the quiet way out of the onboarding notes; say where they went.
    if (input.takeHintToggle() && game.run.mode === MODE_PLAY) {
      game.hints.show = !game.hints.show;
      const note = currentHint(game);
      game.run.message = game.hints.show
        ? (note ? 'Field notes on.' : 'All field notes done.')
        : 'Field notes off. Press H to bring them back.';
      game.run.messageUntil = game.clock + 2.6;
    }

    let jump = false;
    let place = false;
    if (accumulator >= STEP) {
      jump = input.takeJump();
      place = input.takePlace();
    }

    while (accumulator >= STEP) {
      accumulator -= STEP;
      const tile = tileUnderMouse(game, input.mouse);
      const ctl = { move: input.move(), jump: false, mine: null, place: null };
      if (game.run.mode === MODE_PLAY) {
        ctl.jump = jump;
        jump = false;
        if (input.isMining()) ctl.mine = tile;
        if (place) {
          ctl.place = tile;
          place = false;
        }
      }
      stepGame(game, STEP, ctl);
    }

    updateTarget(game, input.mouse);
    renderer.draw(game, input.mouse);
  }

  document.addEventListener('visibilitychange', () => {
    // A hidden tab keeps its run; nothing advances while it is unseen.
    last = performance.now();
  });
  requestAnimationFrame(frame);
}

if (shot) {
  runShot(shot);
} else {
  // The title sits over a staged Bloom cavern, so the first screen shows the twist at work.
  stageShot('start', game);
  runGame();
}
