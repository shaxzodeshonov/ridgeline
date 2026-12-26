import { clock, gap, SPLITS } from '../game/run.ts';
import type { Best, Quality, Saves } from '../game/saves.ts';
import { creditsList } from './credits.ts';
import { el } from './dom.ts';

export interface ScreenActions {
  ride: () => void;
  resume: () => void;
  restart: () => void;
  menu: () => void;
  share: () => Promise<string>;
  settingsChanged: () => void;
  /** Quality needs a fresh start of the graphics. */
  qualityChanged: (quality: Quality) => void;
  click: () => void;
}
export interface Result { time: number; splits: readonly number[]; crashes: number; isBest: boolean; before: Best | null }

type Name = 'menu' | 'pause' | 'results' | 'settings' | 'credits';

/** Menu, pause, results, settings and credits. Works with mouse, keyboard and gamepad. */
export class Screens {
  readonly element = el('div.screens');
  current: Name | null = null;
  private readonly actions: ScreenActions;
  private readonly saves: Saves;
  /** Where "Back" goes. */
  private from: Name = 'menu';
  private wantedQuality: Quality | null = null;

  constructor(saves: Saves, actions: ScreenActions) {
    this.saves = saves;
    this.actions = actions;
    this.element.addEventListener('keydown', (event) => {
      if (event.code === 'ArrowDown' || event.code === 'ArrowUp') {
        // The arrows still belong to sliders and lists.
        if (event.target instanceof HTMLSelectElement) return;
        event.preventDefault();
        this.move(event.code === 'ArrowDown' ? 1 : -1);
      }
    });
  }

  hide(): void {
    this.current = null;
    this.element.replaceChildren();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  private show(name: Name, ...children: (Node | string)[]): void {
    this.current = name;
    this.element.replaceChildren(el(`section.screen.${name}` as 'section', {}, ...children));
    this.element.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }

  private button(text: string, onclick: () => void, main = false): HTMLButtonElement {
    return el(main ? 'button.main' : 'button', { type: 'button', onclick: () => { this.actions.click(); onclick(); } }, text);
  }

  menu(): void {
    this.from = 'menu';
    const { best } = this.saves;
    this.show('menu',
      el('h1', {}, 'Ridgeline'),
      el('p', {}, best ? `Your best: ${clock(best.time, 2)}. Beat your ghost.` : 'One mountain, 2.5 km down, and the weather gets worse.'),
      el('nav', {}, this.button('Ride', this.actions.ride, true), this.button('Settings', () => this.settings()), this.button('Credits', () => this.credits())));
  }

  pause(): void {
    this.from = 'pause';
    this.show('pause', el('h2', {}, 'Paused'),
      el('nav', {}, this.button('Keep riding', this.actions.resume, true), this.button('Start over', this.actions.restart),
        this.button('Settings', () => this.settings()), this.button('Quit to menu', this.actions.menu)),
      this.controls());
  }

  private controls(): HTMLElement {
    const rows: [string, string, string][] = [
      ['Throttle', 'W', 'RT'], ['Front brake', 'S', 'LT'], ['Rear brake', 'Space', 'A'], ['Steer', 'A / D', 'left stick'], ['Shift your weight', '↑ / ↓', 'left stick'],
      ['Wipe visor', 'F', 'X'], ['Gears', 'Q / E', 'LB / RB'], ['Checkpoint', 'C', 'Y'], ['Start over', 'R', 'hold Y'],
    ];
    return el('table.controls', {}, el('tr', {}, el('th', {}, ''), el('th', {}, 'Keyboard'), el('th', {}, 'Gamepad')),
      ...rows.map(([what, key, pad]) => el('tr', {}, el('th', {}, what), el('td', {}, key), el('td', {}, pad))));
  }

  results(result: Result): void {
    this.from = 'results';
    const { before } = result;
    const status = el('p.status', { ariaLive: 'polite' });
    const share = this.button('Save picture', () => { void this.actions.share().then((text) => { status.textContent = text; }); });
    this.show('results',
      el('h2', {}, result.isBest ? (before ? 'New best time' : 'You made it down') : 'You made it down'),
      el('div.time', {}, clock(result.time, 2), ...(before ? [el(result.time <= before.time ? 'span.ahead' : 'span.behind', {}, gap(result.time - before.time))] : [])),
      el('p', {}, result.crashes === 0 ? 'No crashes.' : result.crashes === 1 ? '1 crash.' : `${result.crashes} crashes.`),
      el('nav', {}, this.button('Ride again', this.actions.restart, true), share, this.button('Menu', this.actions.menu)),
      status,
      el('table.splits', {}, ...Array.from({ length: SPLITS }, (_, i) => {
        const time = result.splits[i] ?? 0;
        const difference = before ? time - before.splits[i]! : null;
        return el('tr', {}, el('th', {}, i === SPLITS - 1 ? 'Finish' : `${(i + 1) * 250} m`), el('td', {}, clock(time, 2)),
          el(difference === null ? 'td' : difference <= 0 ? 'td.ahead' : 'td.behind', {}, difference === null ? '' : gap(difference)));
      })));
  }

  private back(): void {
    const quality = this.wantedQuality;
    this.wantedQuality = null;
    if (quality && quality !== this.saves.settings.quality) {
      this.saves.settings.quality = quality;
      this.saves.write();
      this.actions.qualityChanged(quality);
    }
    if (this.from === 'pause') this.pause();
    else this.menu();
  }

  credits(): void {
    this.show('credits', el('h2', {}, 'Credits'), creditsList(), el('nav', {}, this.button('Back', () => this.back(), true)));
  }

  settings(): void {
    const s = this.saves.settings;
    const changed = (): void => { this.saves.apply(); this.saves.write(); this.actions.settingsChanged(); };
    const slider = (label: string, key: 'volume' | 'ridingHelp' | 'fieldOfView' | 'cameraShake' | 'horizonLock', min: number, max: number, step: number, text: (v: number) => string): HTMLElement => {
      const value = el('output', {}, text(s[key]));
      const input = el('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(s[key]) });
      input.oninput = () => { s[key] = Number(input.value); value.textContent = text(s[key]); changed(); };
      return el('label', {}, el('span', {}, label), input, value);
    };
    const tick = (label: string, key: 'motionBlur' | 'ghost' | 'miles'): HTMLElement => {
      const input = el('input', { type: 'checkbox', checked: s[key] });
      input.onchange = () => { s[key] = input.checked; changed(); };
      return el('label', {}, el('span', {}, label), input);
    };
    const percent = (v: number): string => `${Math.round(v * 100)}%`;
    const quality = el('select', {}, ...(['high', 'medium', 'low'] as const).map((q) => el('option', { value: q, selected: q === (s.quality ?? 'high') }, q[0]!.toUpperCase() + q.slice(1))));
    // A new quality needs new graphics, and that would throw away a ride in progress.
    quality.disabled = this.from === 'pause';
    const note = quality.disabled ? 'main menu only' : 'reloads on Back';
    this.wantedQuality = null;
    quality.onchange = () => { this.wantedQuality = quality.value as Quality; };
    this.show('settings', el('h2', {}, 'Settings'),
      el('div.fields', {},
        slider('Riding help', 'ridingHelp', 0, 1, 0.05, (v) => (v === 0 ? 'off' : percent(v))),
        slider('Volume', 'volume', 0, 1, 0.05, percent),
        el('label', {}, el('span', {}, 'Graphics'), quality, el('output', {}, note)),
        slider('Field of view', 'fieldOfView', 60, 110, 1, (v) => `${v}°`),
        slider('Camera shake', 'cameraShake', 0, 1, 0.05, percent),
        slider('Keep horizon level', 'horizonLock', 0, 1, 0.05, percent),
        tick('Motion blur', 'motionBlur'), tick('Show my best ride as a ghost', 'ghost'), tick('Miles per hour', 'miles')),
      el('p', {}, 'Too hard? Turn riding help up. It follows the trail and slows down for corners. Off is for experts.'),
      el('p', {}, 'Feeling sick? Turn camera shake down and keep the horizon level.'),
      el('nav', {}, this.button('Back', () => this.back(), true)));
  }

  /** Moves the focus, for arrows and the gamepad. */
  move(step: number): void {
    const all = [...this.element.querySelectorAll<HTMLElement>('button, input, select:enabled')];
    if (all.length === 0) return;
    const at = all.indexOf(document.activeElement as HTMLElement);
    all[(at + step + all.length) % all.length]!.focus();
  }

  /** Left and right on a slider or list. */
  nudge(step: number): void {
    const target = document.activeElement;
    if (target instanceof HTMLInputElement && target.type === 'range') {
      if (step > 0) target.stepUp(); else target.stepDown();
      target.dispatchEvent(new Event('input'));
    } else if (target instanceof HTMLSelectElement) {
      target.selectedIndex = Math.min(target.options.length - 1, Math.max(0, target.selectedIndex + step));
      target.dispatchEvent(new Event('change'));
    }
  }

  press(): void {
    const target = document.activeElement;
    if (target instanceof HTMLButtonElement || target instanceof HTMLInputElement) target.click();
  }

  /** Esc or B. Returns false when there is nothing to go back to. */
  escape(): boolean {
    if (this.current === 'settings' || this.current === 'credits') {
      this.back();
      return true;
    }
    return false;
  }
}
