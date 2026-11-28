// Tiny shared state: the time of day shown by the volvella (minutes from
// midnight, destination time) and the stop to highlight as "next".
type Listener = () => void;

class Store {
  minutes = 11 * 60;
  nextStopId: string | null = null;
  focusStopId: string | null = null; // keyboard focus from the DOM mirror
  manualTime = false;                // the dial was turned by hand: highlight by dial time
  private listeners = new Set<Listener>();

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
