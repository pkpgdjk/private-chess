export type FeedbackEvent =
  | 'select'
  | 'move'
  | 'capture'
  | 'check'
  | 'castle'
  | 'illegal'
  | 'win'
  | 'loss'
  | 'draw';

let audioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }

  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

  if (!AudioCtx) {
    return null;
  }

  try {
    if (!audioContext) {
      audioContext = new AudioCtx();
    }
    if (audioContext.state === 'suspended') {
      void audioContext.resume().catch(() => undefined);
    }
    return audioContext;
  } catch {
    return null;
  }
}

function playTone(
  ctx: AudioContext,
  options: {
    startOffset?: number;
    frequency: number;
    endFrequency?: number;
    duration: number;
    gain: number;
    type?: OscillatorType;
  },
) {
  const now = ctx.currentTime + (options.startOffset ?? 0);
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();

  osc.type = options.type ?? 'triangle';
  osc.frequency.setValueAtTime(options.frequency, now);
  if (options.endFrequency !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(40, options.endFrequency),
      now + options.duration,
    );
  }

  amp.gain.setValueAtTime(0.0001, now);
  amp.gain.exponentialRampToValueAtTime(options.gain, now + 0.008);
  amp.gain.exponentialRampToValueAtTime(0.0001, now + options.duration);

  osc.connect(amp);
  amp.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + options.duration + 0.02);
}

function triggerSound(event: FeedbackEvent) {
  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }

  try {
    switch (event) {
      case 'select':
        playTone(ctx, { frequency: 520, endFrequency: 340, duration: 0.035, gain: 0.03, type: 'sine' });
        break;
      case 'move':
        playTone(ctx, { frequency: 240, endFrequency: 115, duration: 0.075, gain: 0.085, type: 'triangle' });
        break;
      case 'castle':
        playTone(ctx, { frequency: 230, endFrequency: 115, duration: 0.065, gain: 0.08, type: 'triangle' });
        playTone(ctx, { startOffset: 0.065, frequency: 280, endFrequency: 140, duration: 0.065, gain: 0.07, type: 'triangle' });
        break;
      case 'capture':
        playTone(ctx, { frequency: 340, endFrequency: 95, duration: 0.095, gain: 0.11, type: 'sawtooth' });
        playTone(ctx, { startOffset: 0.015, frequency: 190, endFrequency: 85, duration: 0.07, gain: 0.08, type: 'triangle' });
        break;
      case 'check':
        playTone(ctx, { frequency: 660, endFrequency: 520, duration: 0.13, gain: 0.09, type: 'sine' });
        playTone(ctx, { startOffset: 0.05, frequency: 880, endFrequency: 640, duration: 0.15, gain: 0.07, type: 'triangle' });
        break;
      case 'illegal':
        playTone(ctx, { frequency: 150, endFrequency: 105, duration: 0.1, gain: 0.065, type: 'sawtooth' });
        break;
      case 'win':
        playTone(ctx, { frequency: 523.25, duration: 0.16, gain: 0.075, type: 'triangle' });
        playTone(ctx, { startOffset: 0.09, frequency: 659.25, duration: 0.18, gain: 0.075, type: 'triangle' });
        playTone(ctx, { startOffset: 0.18, frequency: 783.99, duration: 0.28, gain: 0.085, type: 'sine' });
        break;
      case 'loss':
      case 'draw':
        playTone(ctx, { frequency: 392, duration: 0.16, gain: 0.065, type: 'triangle' });
        playTone(ctx, { startOffset: 0.11, frequency: 311.13, duration: 0.26, gain: 0.065, type: 'sine' });
        break;
    }
  } catch {
    // Ignore Web Audio failures when browser policy blocks playback.
  }
}

function triggerHaptic(event: FeedbackEvent) {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return;
  }

  try {
    switch (event) {
      case 'select':
        navigator.vibrate(6);
        break;
      case 'move':
        navigator.vibrate(12);
        break;
      case 'castle':
        navigator.vibrate([10, 18, 12]);
        break;
      case 'capture':
        navigator.vibrate([14, 22, 12]);
        break;
      case 'check':
        navigator.vibrate([22, 28, 22]);
        break;
      case 'illegal':
        navigator.vibrate([16, 16]);
        break;
      case 'win':
      case 'loss':
      case 'draw':
        navigator.vibrate([26, 36, 26]);
        break;
    }
  } catch {
    // Ignore environments that restrict navigator.vibrate.
  }
}

export function playFeedback(
  event: FeedbackEvent,
  options: { sound: boolean; haptic: boolean },
): void {
  if (options.sound) {
    triggerSound(event);
  }
  if (options.haptic) {
    triggerHaptic(event);
  }
}
