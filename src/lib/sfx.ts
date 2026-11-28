// Procedural Cyberpunk 2077 Web Audio SFX synthesizer
// Lazily initializes AudioContext strictly inside user gesture callbacks to avoid autoplay warnings.

class CyberSfxEngine {
  private ctx: AudioContext | null = null;
  public enabled = true;

  private ensureContext(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType = 'triangle',
    gainPeak = 0.06,
    freqEnd?: number,
    delay = 0
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), start + duration);
    }

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(start);
    osc.stop(start + duration + 0.01);
  }

  public click() {
    this.tone(920, 0.045, 'square', 0.035, 420);
  }

  public hover() {
    this.tone(1320, 0.025, 'sine', 0.018, 1500);
  }

  public lockIn() {
    this.tone(540, 0.055, 'sawtooth', 0.04, 880);
  }

  public flip() {
    this.tone(420, 0.06, 'triangle', 0.04, 780);
  }

  public correct() {
    this.tone(587.33, 0.08, 'triangle', 0.055, undefined, 0);
    this.tone(880, 0.14, 'triangle', 0.06, undefined, 0.06);
  }

  public error() {
    this.tone(220, 0.12, 'sawtooth', 0.055, 130, 0);
    this.tone(160, 0.16, 'sawtooth', 0.05, 95, 0.08);
  }

  public breach() {
    this.tone(330, 0.07, 'square', 0.045, 660, 0);
    this.tone(660, 0.12, 'triangle', 0.05, 990, 0.06);
  }

  public levelUp() {
    this.tone(523.25, 0.09, 'triangle', 0.06, undefined, 0);
    this.tone(659.25, 0.09, 'triangle', 0.06, undefined, 0.08);
    this.tone(783.99, 0.11, 'triangle', 0.065, undefined, 0.16);
    this.tone(1046.5, 0.22, 'triangle', 0.07, undefined, 0.25);
  }
}

export const sfx = new CyberSfxEngine();
