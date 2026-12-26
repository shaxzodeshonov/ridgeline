import { clock, gap } from '../game/run.ts';
import { el } from './dom.ts';

/** Speed, gear and time. Text changes only when a number changes. */
export class Hud {
  readonly element: HTMLElement;
  private readonly speed = el('b');
  private readonly unit = el('small');
  private readonly gear = el('i');
  private readonly time = el('div.hud-time');
  private readonly split = el('div.hud-split');
  private readonly count = el('div.hud-count');
  private readonly hint = el('div.hud-hint');
  private shownSpeed = -1;
  private shownGear = -1;
  private shownTime = -1;
  private splitTimer = 0;
  private countTimer = 0;

  constructor() {
    this.count.setAttribute('aria-live', 'assertive');
    this.hint.setAttribute('aria-live', 'polite');
    this.element = el('div.hud', { hidden: true }, this.time, this.split, this.count, this.hint, el('div.hud-speed', {}, this.speed, this.unit, this.gear));
  }

  update(metresPerSecond: number, gear: number, seconds: number, miles: boolean): void {
    const speed = Math.round(Math.max(0, metresPerSecond) * (miles ? 2.23694 : 3.6));
    if (speed !== this.shownSpeed) {
      this.speed.textContent = String(this.shownSpeed = speed);
      this.unit.textContent = miles ? 'mph' : 'km/h';
    }
    if (gear !== this.shownGear) this.gear.textContent = String(this.shownGear = gear);
    const tenths = Math.floor(seconds * 10);
    if (tenths !== this.shownTime) {
      this.shownTime = tenths;
      this.time.textContent = clock(seconds);
    }
  }

  /** `difference` is against the best run, if there is one. */
  showSplit(time: number, difference: number | null): void {
    this.split.replaceChildren(el('span', {}, clock(time, 2)));
    if (difference !== null) this.split.append(el(difference <= 0 ? 'span.ahead' : 'span.behind', {}, gap(difference)));
    this.split.classList.add('on');
    clearTimeout(this.splitTimer);
    this.splitTimer = window.setTimeout(() => this.split.classList.remove('on'), 3000);
  }

  showCount(text: string, seconds = 0.9): void {
    this.count.textContent = text;
    this.count.classList.remove('on');
    // Starts the animation again.
    void this.count.offsetWidth;
    this.count.classList.toggle('on', text !== '');
    clearTimeout(this.countTimer);
    this.countTimer = window.setTimeout(() => this.count.classList.remove('on'), seconds * 1000);
  }

  showHint(parts: readonly (string | { key: string })[] | null): void {
    this.hint.classList.toggle('on', parts !== null);
    if (parts) this.hint.replaceChildren(...parts.map((p) => typeof p === 'string' ? p : el('kbd', {}, p.key)));
  }

  /** Clears everything left over from the last run. */
  reset(): void {
    this.split.classList.remove('on');
    this.count.classList.remove('on');
  }
}
