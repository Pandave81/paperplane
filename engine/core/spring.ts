// Damped spring. ζ = 1 is critically damped; ζ ≈ 0.6 gives a ~8% overshoot.
export class Spring {
  value: number;
  velocity = 0;
  target: number;
  omega: number;
  zeta: number;

  constructor(value: number, omega = 10, zeta = 1) {
    this.value = this.target = value;
    this.omega = omega;
    this.zeta = zeta;
  }

  /** Advances the spring; returns true while it is still moving. */
  step(dt: number): boolean {
    const { omega: w, zeta: z } = this;
    // semi-implicit Euler in small substeps for stability
    const n = Math.ceil(dt / (1 / 240));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      const a = -w * w * (this.value - this.target) - 2 * z * w * this.velocity;
      this.velocity += a * h;
      this.value += this.velocity * h;
    }
    const settled = Math.abs(this.value - this.target) < 1e-4 && Math.abs(this.velocity) < 1e-3;
    if (settled) { this.value = this.target; this.velocity = 0; }
    return !settled;
  }

  snap(v: number) { this.value = this.target = v; this.velocity = 0; }
}

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
export const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
export function easeOutBack(t: number, s = 1.4) { const c = s + 1; return 1 + c * (t - 1) ** 3 + s * (t - 1) ** 2; }
