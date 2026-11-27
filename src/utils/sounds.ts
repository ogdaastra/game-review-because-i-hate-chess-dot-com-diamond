import type { MoveClassification } from '../types/chess';

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (Ctx) {
      audioCtx = new Ctx();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(
  freq: number,
  duration: number,
  type: OscillatorType,
  gainPeak: number,
  endFreq?: number,
  delay: number = 0
) {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq) {
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

/**
 * Crisp synthesized wooden chess board audio (zero external mp3 files needed).
 */
export function playMoveSound(options: {
  enabled: boolean;
  captured?: boolean;
  isCheck?: boolean;
  isCastle?: boolean;
  classification?: MoveClassification;
}) {
  if (!options.enabled) return;

  if (options.classification === 'brilliant') {
    // Tactile wood thock + sparkling cyan triad chime
    playTone(190, 0.07, 'triangle', 0.14, 95);
    playTone(587.33, 0.18, 'sine', 0.08, undefined, 0.02);
    playTone(880, 0.24, 'sine', 0.07, undefined, 0.08);
    return;
  }

  if (options.isCheck) {
    playTone(230, 0.07, 'triangle', 0.14, 110);
    playTone(520, 0.14, 'sine', 0.08, 440, 0.015);
    return;
  }

  if (options.isCastle) {
    playTone(185, 0.065, 'triangle', 0.13, 95, 0);
    playTone(215, 0.065, 'triangle', 0.13, 110, 0.075);
    return;
  }

  if (options.captured) {
    playTone(260, 0.08, 'sawtooth', 0.09, 90);
    playTone(150, 0.06, 'triangle', 0.14, 75, 0.01);
    return;
  }

  // Standard crisp wooden piece placement
  playTone(195, 0.065, 'triangle', 0.14, 92);
}
