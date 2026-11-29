// Tiny shared state: the time of day shown by the volvella (minutes from
// midnight, destination time) and the stop to highlight as "next".
type Listener = () => void;

class Store {
  minutes = 11 * 60;
  nextStopId: string | null = null;
  focusStopId: string | null = null; // keyboard focus from the DOM mirror
  selectedStopId: string | null = null; // tapped in the scene or the timeline
  manualTime = false;                // the dial was turned by hand: highlight by dial time
  /** Stops switched to plan B; remembered per trip so the choice survives page turns and reloads. */
  planB = new Set<string>();
  private planBKey = '';
  private listeners = new Set<Listener>();

  loadPlanB(slug: string) {
    this.planBKey = `paperplane:planb:${slug}`;
    try { this.planB = new Set(JSON.parse(localStorage.getItem(this.planBKey) ?? '[]')); } catch { this.planB = new Set(); }
  }
  setPlanB(stopId: string, on: boolean) {
    if (on) this.planB.add(stopId); else this.planB.delete(stopId);
    try { localStorage.setItem(this.planBKey, JSON.stringify([...this.planB])); } catch { /* private mode */ }
  }

  setMinutes(m: number) {
    const v = ((m % 1440) + 1440) % 1440;
    if (Math.abs(v - this.minutes) < 0.01) return;
    this.minutes = v;
    this.emit();
  }
  emit() { for (const l of this.listeners) l(); }
  on(l: Listener) { this.listeners.add(l); return () => this.listeners.delete(l); }
}

export const store = new Store();
