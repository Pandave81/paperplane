// Optional paper sounds, off by default (the choice is remembered).
// Synthesised with WebAudio: no files to download, nothing to cache.
const KEY = 'paperplane:sound';

class Sound {
  private ctx: AudioContext | null = null;
  enabled = localStorage.getItem(KEY) === 'on';

  toggle(): boolean {
    this.enabled = !this.enabled;
    localStorage.setItem(KEY, this.enabled ? 'on' : 'off');
    if (this.enabled) this.tick();
    return this.enabled;
  }

  private ac(): AudioContext | null {
    if (!this.enabled) return null;
    this.ctx ??= new AudioContext();
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  /** Page turn: a short band-passed noise swish. */
  page() {
    const ac = this.ac();
    if (!ac) return;
    const len = 0.32, buf = ac.createBuffer(1, ac.sampleRate * len, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 1.6);
    const src = ac.createBufferSource(); src.buffer = buf;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.7;
    bp.frequency.setValueAtTime(900, ac.currentTime); bp.frequency.exponentialRampToValueAtTime(3200, ac.currentTime + len);
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.18, ac.currentTime + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + len);
    src.connect(bp).connect(g).connect(ac.destination);
    src.start();
  }

  /** Selection: a soft wooden tick. */
  tick() {
    const ac = this.ac();
    if (!ac) return;
    const o = ac.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(1500, ac.currentTime); o.frequency.exponentialRampToValueAtTime(700, ac.currentTime + 0.06);
    const g = ac.createGain(); g.gain.setValueAtTime(0.08, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.08);
    o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.1);
  }
}

export const sound = new Sound();
