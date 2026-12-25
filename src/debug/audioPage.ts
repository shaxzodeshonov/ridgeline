import { config } from '../core/config.ts';
import { engineMix, createEngineMix } from '../audio/engineMix.ts';
import { measureRpm, seamClick, CLICK_LIMIT } from '../audio/loopCheck.ts';
import { GameSound } from '../audio/gameSound.ts';
import { type Loop } from '../audio/mixer.ts';
import { ENGINE_RPMS, loopFiles, shots, type ShotName } from '../audio/soundList.ts';

/** ?audio  Every sound by itself: rpm and load sliders, a solo button per layer, and a volume meter. */
export function audioPage(): void {
  const page = document.createElement('main');
  page.className = 'audio-page';
  page.innerHTML = `<h1>Sound test</h1>
    <p><button id="go">Start sound</button> <span id="note">Browsers need a click before any sound.</span></p>
    <canvas id="meter" width="520" height="26"></canvas>
    <label>Rpm <input id="rpm" type="range" min="1200" max="11500" value="1800" step="10"><output></output></label>
    <label>Load <input id="load" type="range" min="0" max="1" value="0" step="0.01"><output></output></label>
    <p><button id="blip">Blip</button> <button id="sweep">Sweep up and down</button>
      <button data-solo="">Both sets</button> <button data-solo="on">Only throttle on</button>
      <button data-solo="off">Only throttle off</button></p>
    <pre id="mix"></pre>
    <h2>Loops, one at a time</h2><div id="loops"></div>
    <h2>Single sounds</h2><div id="shots"></div>
    <h2>Loop check</h2><pre id="check">Runs after you press start.</pre>`;
  document.body.append(page);
  const find = <T extends HTMLElement>(selector: string): T => page.querySelector<T>(selector)!;
  const rpm = find<HTMLInputElement>('#rpm');
  const load = find<HTMLInputElement>('#load');
  const sound = new GameSound();
  void sound.mixer.preload();
  let motion: ((t: number) => [number, number] | null) | null = null;
  let moved = 0;
  let solo: { loop: Loop; button: HTMLButtonElement } | null = null;

  const button = (parent: string, text: string, onClick: (b: HTMLButtonElement) => void): void => {
    const b = document.createElement('button');
    b.textContent = text;
    b.onclick = () => onClick(b);
    find(parent).append(b, ' ');
  };
  for (const name of loopFiles) {
    button('#loops', name, (b) => {
      const same = solo?.button === b;
      solo?.loop.source.stop();
      solo?.button.classList.remove('active');
      solo = null;
      if (same || !sound.mixer.running) return;
      const loop = sound.mixer.loop(name, sound.mixer.input('ui'));
      if (!loop) return;
      loop.gain.gain.value = 1;
      b.classList.add('active');
      solo = { loop, button: b };
    });
  }
  for (const name of Object.keys(shots) as ShotName[]) button('#shots', name, () => sound.mixer.play(name, 'ui'));
  for (const b of page.querySelectorAll<HTMLButtonElement>('[data-solo]')) {
    b.onclick = () => { sound.engine.solo = (b.dataset.solo || null) as 'on' | 'off' | null; };
  }
  find('#blip').onclick = () => { moved = 0; motion = (t) => (t > 0.9 ? null : [1800 + 6500 * Math.sin((Math.PI * t) / 0.9), t < 0.4 ? 1 : 0]); };
  find('#sweep').onclick = () => { moved = 0; motion = (t) => (t > 12 ? null : t < 6 ? [1800 + 9200 * (t / 6), 1] : [11000 - 9200 * ((t - 6) / 6), 0]); };
  find('#go').onclick = () => {
    void sound.start().then(async () => {
      find('#note').textContent = sound.mixer.missing.length ? `Missing: ${sound.mixer.missing.join(', ')}` : 'Running.';
      const lines: string[] = [];
      const box = find('#check');
      for (const name of loopFiles) {
        const answer = await fetch(`${import.meta.env.BASE_URL}assets/audio/${name}.wav`);
        const data = await sound.mixer.context!.decodeAudioData(await answer.arrayBuffer());
        const samples = data.getChannelData(0);
        const click = seamClick(samples);
        const measured = name.startsWith('engine') ? `  ${measureRpm(samples, data.sampleRate).toFixed(0)} rpm` : '';
        lines.push(`${click > CLICK_LIMIT ? 'CLICKS' : 'ok    '} ${name.padEnd(18)}${measured}`);
        box.textContent = lines.join('\n');
        await new Promise((resolve) => setTimeout(resolve));
      }
    });
  };

  const meter = find<HTMLCanvasElement>('#meter').getContext('2d')!;
  const wave = new Float32Array(2048);
  const mix = createEngineMix();
  let last = 0;
  const frame = (time: number): void => {
    const seconds = Math.min(0.05, (time - last) / 1000);
    last = time;
    if (motion) {
      moved += seconds;
      const now = motion(moved);
      if (now) { rpm.value = String(now[0]); load.value = String(now[1]); } else motion = null;
    }
    rpm.nextElementSibling!.textContent = rpm.value;
    load.nextElementSibling!.textContent = Number(load.value).toFixed(2);
    engineMix(Number(rpm.value), mix);
    find('#mix').textContent = `${ENGINE_RPMS[mix.low]} rpm loop  volume ${mix.lowGain.toFixed(2)}  speed ${mix.lowRate.toFixed(2)}\n`
      + `${ENGINE_RPMS[mix.low + 1]} rpm loop  volume ${mix.highGain.toFixed(2)}  speed ${mix.highRate.toFixed(2)}`;
    if (sound.mixer.running) {
      sound.mixer.update(false, false);
      sound.engine.update(Number(rpm.value), Number(load.value), 1, Number(rpm.value) >= config.engine.limitRpm, false, seconds);
      sound.mixer.input('engine').gain.value = solo ? 0 : 1;
      sound.mixer.analyser.getFloatTimeDomainData(wave);
      let top = 0;
      for (const v of wave) top = Math.max(top, Math.abs(v));
      const db = 20 * Math.log10(top + 1e-6);
      meter.fillStyle = '#14171a';
      meter.fillRect(0, 0, 520, 26);
      meter.fillStyle = db > -1 ? '#e2571e' : '#5fb37a';
      meter.fillRect(0, 0, Math.max(0, 1 + db / 60) * 520, 26);
      meter.fillStyle = '#fff';
      meter.font = '13px system-ui';
      meter.fillText(`${db.toFixed(0)} dB`, 8, 18);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
