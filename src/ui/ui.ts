import { clock, difference } from '../game/run.ts';
import { DEFAULT_SETTINGS, type Best, type Settings } from '../game/saves.ts';
import { credits } from './credits.ts';

/** Every screen on top of the game, in plain HTML. */
export interface UiActions {
  start: () => void;
  resume: () => void;
  restart: () => void;
  menu: () => void;
  settings: (settings: Settings) => void;
  share: () => void;
  tick: () => void;
}
type Screen = 'loading' | 'menu' | 'settings' | 'credits' | 'pause' | 'results' | null;

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
};

export class Ui {
  screen: Screen = null;
  private readonly actions: UiActions;
  readonly root = make('div', 'ui');
  private readonly touch: boolean;
  private readonly panels = {} as Record<Exclude<Screen, null>, HTMLElement>;
  private readonly hud = make('div', 'hud');
  private readonly speed = make('span', 'speed', '0');
  private readonly gear = make('span', 'gear', '1');
  private readonly time = make('div', 'time', '0:00.00');
  private readonly split = make('div', 'split');
  private readonly count = make('div', 'count');
  private readonly hint = make('div', 'keys');
  private readonly bar = make('div', 'fill');
  private readonly what = make('p', 'what');
  private back: 'menu' | 'pause' = 'menu';
  private splitTimer = 0;
  private lastSpeed = -1;
  private lastGear = -1;
  private lastTime = '';
  private settings: Settings;

  constructor(settings: Settings, actions: UiActions, touch: boolean) {
    this.touch = touch;
    this.root.classList.toggle('touch', touch);
    this.actions = actions;
    this.settings = settings;
    this.build();
    document.body.append(this.root);
  }

  private button(parent: HTMLElement, text: string, onClick: () => void, main = false): HTMLButtonElement {
    const b = make('button', main ? 'main' : '', text);
    b.type = 'button';
    b.onclick = () => { this.actions.tick(); onClick(); };
    parent.append(b);
    return b;
  }

  private panel(name: Exclude<Screen, null>, label: string): HTMLElement {
    const p = make('section', `panel ${name}`);
    p.setAttribute('aria-label', label);
    p.hidden = true;
    this.panels[name] = p;
    this.root.append(p);
    return p;
  }

  private build(): void {
    const dial = make('div', 'dial');
    dial.append(this.speed, make('span', 'unit', 'km/h'), this.gear);
    this.hud.append(this.time, this.split, dial);
    this.hud.hidden = true;
    this.count.setAttribute('aria-live', 'polite');
    this.root.append(this.hud, this.count, this.hint);
    if (this.touch) this.root.append(make('div', 'turn', 'Turn your phone sideways to ride'));

    const loading = this.panel('loading', 'Loading');
    const track = make('div', 'track');
    track.append(this.bar);
    loading.append(make('h1', '', 'Ridgeline'), track, this.what);

    const menu = this.panel('menu', 'Main menu');
    menu.append(make('h1', '', 'Ridgeline'), make('p', 'lead', 'One mountain. One bike. The weather gets worse all the way down.'), make('p', 'best'));
    const main = make('nav');
    menu.append(main);
    this.button(main, 'Ride', this.actions.start, true);
    this.button(main, 'Settings', () => this.open('settings'));
    this.button(main, 'Credits', () => this.open('credits'));
    menu.append(this.controlsTable());

    const pause = this.panel('pause', 'Paused');
    pause.append(make('h2', '', 'Paused'));
    const stop = make('nav');
    pause.append(stop);
    this.button(stop, 'Keep riding', this.actions.resume, true);
    this.button(stop, 'Restart run', this.actions.restart);
    this.button(stop, 'Settings', () => this.open('settings'));
    this.button(stop, 'Main menu', this.actions.menu);

    const results = this.panel('results', 'Results');
    results.append(make('h2', 'verdict'), make('p', 'final'), make('p', 'against'), make('table', 'splits'));
    const after = make('nav');
    results.append(after);
    this.button(after, 'Ride again', this.actions.restart, true);
    this.button(after, this.touch ? 'Share picture' : 'Save picture', this.actions.share);
    this.button(after, 'Main menu', this.actions.menu);

    const creditsPanel = this.panel('credits', 'Credits');
    creditsPanel.append(make('h2', '', 'Credits'));
    for (const c of credits) {
      const p = make('p');
      p.append(make('strong', '', c.what), make('br'), `${c.who}. ${c.license}.`);
      creditsPanel.append(p);
    }
    this.button(creditsPanel, 'Back', () => this.open('menu'));
    this.buildSettings();
  }

  private controlsTable(): HTMLElement {
    const t = make('table', 'controls');
    const touch = [
      ['Steer', 'Left thumb, left and right'], ['Lean', 'Left thumb, up and down'], ['Ride', 'Gas'], ['Slow down', 'Brake'], ['Swing the rear out', 'Slide'],
      ['Clean the visor', 'Wipe'],
    ];
    t.append(...(this.touch ? touch : [
      ['Throttle', 'W', 'Right trigger'], ['Front brake', 'S', 'Left trigger'], ['Rear brake', 'Space', 'A'], ['Steer', 'A / D', 'Left stick'],
      ['Lean forward / back', '↑ / ↓', 'Left stick'], ['Wipe visor', 'F', 'X'], ['Last checkpoint', 'C', 'Y'], ['Restart run', 'R', 'Hold Y'], ['Pause', 'Esc', 'Menu'],
    ]).map((row) => { const tr = make('tr'); tr.append(...row.map((c, i) => make(i ? 'td' : 'th', '', c))); return tr; }));
    return t;
  }

  private buildSettings(): void {
    const p = this.panel('settings', 'Settings');
    p.append(make('h2', '', 'Settings'));
    const inputs: (() => void)[] = [];
    const change = (part: Partial<Settings>): void => {
      this.settings = { ...this.settings, ...part };
      this.actions.settings(this.settings);
    };
    const row = (label: string, control: HTMLElement, value?: HTMLElement): void => {
      const l = make('label');
      l.append(make('span', '', label), control);
      if (value) l.append(value);
      p.append(l);
    };
    const slider = (label: string, key: 'volume' | 'cameraShake' | 'horizonLock' | 'fieldOfView' | 'ridingHelp' | 'landingHelp', min: number, max: number, step: number, show: (v: number) => string): void => {
      const input = make('input');
      input.type = 'range'; input.min = String(min); input.max = String(max); input.step = String(step);
      const value = make('output');
      const refresh = (): void => { input.value = String(this.settings[key]); value.textContent = show(this.settings[key]); };
      input.oninput = () => { change({ [key]: Number(input.value) }); refresh(); };
      inputs.push(refresh);
      row(label, input, value);
    };
    const check = (label: string, key: 'automaticGears' | 'wipeForMe' | 'ghost'): void => {
      const input = make('input');
      input.type = 'checkbox';
      input.onchange = () => change({ [key]: input.checked });
      inputs.push(() => { input.checked = this.settings[key]; });
      row(label, input);
    };
    const percent = (v: number): string => `${Math.round(v * 100)}%`;
    const quality = make('select');
    for (const [value, text] of [['auto', 'Automatic'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']] as const) quality.append(new Option(text, value));
    quality.onchange = () => change({ quality: quality.value as Settings['quality'] });
    inputs.push(() => { quality.value = this.settings.quality; });
    row('Picture quality', quality, make('small', '', 'Reloads the page'));
    slider('Volume', 'volume', 0, 1, 0.05, percent);
    p.append(make('h3', '', 'Comfort'));
    slider('Camera shake', 'cameraShake', 0, 1, 0.05, percent);
    slider('Keep horizon level', 'horizonLock', 0, 1, 0.05, percent);
    slider('Field of view', 'fieldOfView', 60, 110, 1, (v) => `${v}°`);
    p.append(make('h3', '', 'Riding'));
    slider('Help with steering and corners', 'ridingHelp', 0, 1, 0.05, (v) => (v === 0 ? 'Off' : percent(v)));
    slider('Help with landings', 'landingHelp', 0, 1, 0.05, percent);
    check('Change gears for me', 'automaticGears');
    check('Wipe the visor for me', 'wipeForMe');
    check('Show my best run as a ghost', 'ghost');
    const nav = make('nav');
    p.append(nav);
    this.button(nav, 'Back', () => this.open(this.back), true);
    this.button(nav, 'Reset', () => {
      change({ ...DEFAULT_SETTINGS, quality: this.settings.quality });
      for (const refresh of inputs) refresh();
    });
    for (const refresh of inputs) refresh();
  }

  open(screen: Screen): void {
    if (screen === 'settings' && (this.screen === 'menu' || this.screen === 'pause')) this.back = this.screen;
    this.screen = screen;
    for (const [name, panel] of Object.entries(this.panels)) panel.hidden = name !== screen;
    this.root.classList.toggle('open', screen !== null);
    this.hud.hidden = screen !== null && screen !== 'pause';
    if (screen) this.panels[screen].querySelector<HTMLElement>('button.main, button')?.focus();
    else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  /** Esc goes one screen back. */
  escape(): void {
    if (this.screen === 'settings') this.open(this.back);
    else if (this.screen === 'credits') this.open('menu');
  }

  /** The gamepad moves between buttons and sliders like the Tab key. */
  pad(press: 'up' | 'down' | 'ok' | 'back'): void {
    if (press === 'back') return this.escape();
    if (!this.screen) return;
    const items = [...this.panels[this.screen].querySelectorAll<HTMLElement>('button, input, select')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (press === 'ok') items[at]?.click();
    else items[(at + (press === 'up' ? -1 : 1) + items.length) % items.length]?.focus();
  }

  progress(share: number, what: string): void {
    this.bar.style.width = `${Math.round(share * 100)}%`;
    this.what.textContent = what;
  }

  showBest(best: Best | null): void {
    this.panels.menu.querySelector('.best')!.textContent = best ? `Your best: ${clock(best.time)}` : '';
  }

  /** Changes text only when it differs, so the page does no work on most frames. */
  update(speed: number, gear: number, seconds: number): void {
    const kmh = Math.max(0, Math.round(speed * 3.6));
    if (kmh !== this.lastSpeed) this.speed.textContent = String(this.lastSpeed = kmh);
    if (gear !== this.lastGear) this.gear.textContent = String(this.lastGear = gear);
    const text = clock(seconds);
    if (text !== this.lastTime) this.time.textContent = this.lastTime = text;
  }

  countdown(text: string): void {
    if (this.count.textContent === text) return;
    this.count.textContent = text;
    this.count.classList.toggle('go', text === 'GO');
  }

  showSplit(time: number, against: number | null): void {
    this.split.textContent = against === null ? clock(time) : `${clock(time)}  ${difference(time - against)}`;
    this.split.className = `split shown ${against === null ? '' : time <= against ? 'faster' : 'slower'}`;
    clearTimeout(this.splitTimer);
    this.splitTimer = window.setTimeout(() => this.split.classList.remove('shown'), 3000);
  }

  showHint(text: string | null): void {
    if (text !== null && this.hint.textContent !== text) this.hint.textContent = text;
    this.hint.classList.toggle('shown', text !== null);
  }

  results(time: number, splits: readonly number[], before: Best | null, crashes: number): void {
    const p = this.panels.results;
    const record = !before || time < before.time;
    p.querySelector('.verdict')!.textContent = !before ? 'You made it down' : record ? 'New best time' : 'Finished';
    p.querySelector('.final')!.textContent = clock(time);
    const falls = crashes === 0 ? 'No crashes.' : crashes === 1 ? '1 crash.' : `${crashes} crashes.`;
    p.querySelector('.against')!.textContent = before ? `${falls} ${difference(time - before.time)} against your best of ${clock(before.time)}.` : falls;
    const table = p.querySelector('.splits')!;
    table.replaceChildren(...splits.map((t, i) => {
      const row = make('tr');
      const old = before?.splits[i];
      row.append(make('th', '', i === splits.length - 1 ? 'Finish' : `${(i + 1) * 250} m`), make('td', '', clock(t)),
        make('td', old === undefined ? '' : t <= old ? 'faster' : 'slower', old === undefined ? '' : difference(t - old)));
      return row;
    }));
    this.open('results');
  }
}
