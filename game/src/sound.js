// Tiny WebAudio tones generated in code: no audio files, no network. The context is created on
// the first real key press or click, as browsers require, and every sound is a short envelope.

const NOTES = {
  place: { freq: 190, to: 150, time: 0.07, type: 'triangle', gain: 0.05 },
  break: { freq: 140, to: 90, time: 0.09, type: 'square', gain: 0.035 },
  harvest: { freq: 660, to: 1180, time: 0.22, type: 'sine', gain: 0.07 },
  spore: { freq: 320, to: 520, time: 0.16, type: 'sine', gain: 0.05 },
  hint: { freq: 780, to: 1040, time: 0.12, type: 'sine', gain: 0.035 },
  low: { freq: 240, to: 160, time: 0.5, type: 'triangle', gain: 0.05 },
  gem: { freq: 880, to: 1560, time: 0.4, type: 'triangle', gain: 0.08 },
  win: { freq: 520, to: 1040, time: 0.9, type: 'sine', gain: 0.09 },
  lose: { freq: 300, to: 70, time: 1.1, type: 'sawtooth', gain: 0.06 },
};

/** Create the sound player; call it with a sound name. */
export function createSound() {
  let audio = null;

  function context() {
    if (audio) return audio;
    const Engine = window.AudioContext ?? window.webkitAudioContext;
    if (!Engine) return null;
    try {
      audio = new Engine();
    } catch {
      audio = null;
    }
    return audio;
  }

  function play(name) {
    const note = NOTES[name];
    const ctx = context();
    if (!note || !ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = note.type;
      osc.frequency.setValueAtTime(note.freq, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, note.to), now + note.time);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(note.gain, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.time);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + note.time + 0.02);
    } catch {
      // A closed or blocked audio context is silent, never fatal.
    }
  }

  play.unlock = () => {
    const ctx = context();
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  };

  return play;
}
