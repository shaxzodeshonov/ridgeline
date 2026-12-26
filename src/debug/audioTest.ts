import { GameSound, type SoundFrame } from '../audio/gameSound.ts';
import { GROUPS, type Group } from '../audio/mixer.ts';
import { createBikeState } from '../bike/physics.ts';
import { config } from '../core/config.ts';
import { SURFACES, type SurfaceName } from '../world/surfaces.ts';
import '../ui/style.css';

/** Every sound with sliders and solo buttons, without having to ride. Open /audio.html */

const app = document.querySelector('#app')!;
app.innerHTML = '<h1>Sound test</h1><p id="status">Press Start to hear the engine.</p><button id="start">Start</button><div id="controls" hidden></div>';
const status = app.querySelector('#status')!;
const controls = app.querySelector<HTMLElement>('#controls')!;

const sound = new GameSound();
let spin = 0;
const state = createBikeState();
const frame: SoundFrame = {
  surface: 'packed', grounded: true, crashed: false, limiting: false, engineRunning: true, rain: 0, storm: 0, forest: 0,
};
Object.assign(window, { soundTest: { sound, state, frame } });

function slider(name: string, min: number, max: number, step: number, value: number, change: (v: number) => void): void {
  const label = document.createElement('label');
  const input = Object.assign(document.createElement('input'), { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value) });
  const shown = document.createElement('output');
  const update = (): void => { shown.textContent = input.value; change(Number(input.value)); };
  input.addEventListener('input', update);
  label.append(name, input, shown);
  controls.append(label);
  update();
}
function row(title: string): HTMLElement {
  const div = document.createElement('div');
  div.className = 'row';
  div.append(Object.assign(document.createElement('strong'), { textContent: title }));
  controls.append(div);
  return div;
}
function button(parent: HTMLElement, text: string, click: (b: HTMLButtonElement) => void): void {
  const b = Object.assign(document.createElement('button'), { textContent: text });
  b.addEventListener('click', () => click(b));
  parent.append(b);
}

slider('Engine rpm', 1500, 11000, 50, 1800, (v) => { state.rpm = v; frame.limiting = v >= config.engine.limitRpm; });
slider('Throttle', 0, 1, 0.01, 0, (v) => { state.throttle = v; });
slider('Speed (m/s)', 0, 34, 0.5, 0, (v) => { state.speed = v; });
slider('Tyre slip', 0, 3, 0.05, 0, (v) => { state.rearSlip = v; });
slider('Wheelspin (m/s)', 0, 20, 0.5, 0, (v) => { spin = v; });
slider('Rain', 0, 1, 0.05, 0, (v) => { frame.rain = v; });
slider('Storm wind', 0, 1, 0.05, 0, (v) => { frame.storm = v; });
slider('Forest', 0, 1, 0.05, 0, (v) => { frame.forest = v; });


const solo = row('Hear alone');
for (const group of GROUPS) {
  button(solo, group, (b) => {
    const set = sound.mixer!.solo;
    if (set.has(group as Group)) set.delete(group as Group); else set.add(group as Group);
    b.classList.toggle('on');
  });
}
const ground = row('Surface');
for (const name of SURFACES) {
  button(ground, name, (b) => {
    frame.surface = name as SurfaceName;
    for (const other of ground.querySelectorAll('button')) other.classList.toggle('on', other === b);
  });
}
const events = row('Play once');
for (const [text, name, count, group] of [
  ['exhaust pop', 'pop', 6, 'engine'], ['gear shift', 'shift', 3, 'engine'], ['suspension', 'clunk', 3, 'tyres'], ['splash', 'splash', 3, 'tyres'],
  ['light grunt', 'grunt-light', 5, 'rider'], ['medium grunt', 'grunt-medium', 5, 'rider'], ['heavy grunt', 'grunt-heavy', 5, 'rider'],
  ['gasp', 'gasp', 5, 'rider'], ['groan', 'groan', 5, 'rider'], ['visor wipe', 'wipe', 3, 'rider'], ['thunder', 'thunder', 3, 'weather'],
] as const) button(events, text, () => sound.mixer!.playAny(name, count, group));
button(events, 'crash', (b) => { frame.crashed = !frame.crashed; b.classList.toggle('on'); });
button(events, 'engine on/off', (b) => { frame.engineRunning = !frame.engineRunning; b.classList.toggle('on'); });

const meter = Object.assign(document.createElement('meter'), { min: -60, max: 0, high: -3, low: -50, optimum: -12 });
const volume = row('Volume');
const db = document.createElement('output');
volume.append(meter, db);

app.querySelector<HTMLButtonElement>('#start')!.addEventListener('click', async (event) => {
  (event.currentTarget as HTMLButtonElement).disabled = true;
  status.textContent = 'Loading sounds…';
  await sound.start();
  status.textContent = sound.error ?? 'Playing. Move the sliders.';
  if (sound.error) return;
  controls.hidden = false;
  let last = performance.now();
  const samples = new Float32Array(sound.mixer!.meter.fftSize);
  const tick = (now: number): void => {
    state.rearSpin = (state.speed + spin) / 0.34;
    sound.update(state, frame, Math.min(0.1, (now - last) / 1000));
    last = now;
    sound.mixer!.meter.getFloatTimeDomainData(samples);
    let most = 1e-6;
    for (const v of samples) most = Math.max(most, Math.abs(v));
    const level = 20 * Math.log10(most);
    meter.value = level;
    db.textContent = `${level.toFixed(0)} dB peak`;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
