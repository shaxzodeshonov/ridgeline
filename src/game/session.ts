import type { GameSound } from '../audio/gameSound.ts';
import type { BikeSim } from '../bike/physics.ts';
import type { Controls, Input } from '../core/input.ts';
import { Hints, type HintState } from '../ui/hints.ts';
import type { Hud } from '../ui/hud.ts';
import { Screens } from '../ui/screens.ts';
import { drawFinishPicture, savePicture } from '../ui/share.ts';
import type { Stage } from '../view/stage.ts';
import { CHECKPOINT_EVERY } from '../world/trail.ts';
import { track } from './analytics.ts';
import { Ghost, GhostRecorder } from './ghost.ts';
import { Run } from './run.ts';
import type { Best, Quality, Saves } from './saves.ts';

/** Seconds of 3-2-1 the first time, and after a restart. */
const COUNTDOWN = 3;
const QUICK_COUNTDOWN = 0.7;
/** Rolling out after the finish line before the results appear. */
const ROLL_OUT = 1.6;
const PICTURE_AT = 0.9;

export interface SessionParts {
  sim: BikeSim;
  stage: Stage;
  sound: GameSound;
  input: Input;
  saves: Saves;
  hud: Hud;
  /** Covers the picture for a moment while the bike jumps to another place. */
  blink: () => void;
  settingsChanged: () => void;
  qualityChanged: (quality: Quality) => void;
}

/** One visit: menu, countdown, ride, pause, results. The rest of the game only asks for `state`. */
export class Session {
  state: 'menu' | 'riding' | 'paused' | 'results' = 'menu';
  readonly run = new Run();
  readonly screens: Screens;
  private readonly parts: SessionParts;
  private readonly hints: Hints;
  private readonly hintState: HintState = { s: 0, speed: 0, crashes: 0, dirt: 0, riding: false };
  private readonly recorder = new GhostRecorder();
  private ghost: Ghost | null = null;
  private ghostText = '';
  private bestBefore: Best | null = null;
  private wasCrashed = false;
  private sinceFinish = 0;
  private shownHint: string | null = null;
  private shownPad = false;
  /** Seconds spent past a checkpoint that was not ridden through. */
  private lost = 0;
  private picture: HTMLCanvasElement | null = null;
  private pictureWanted = false;

  constructor(parts: SessionParts) {
    this.parts = parts;
    const { sound, saves, hud, stage } = parts;
    this.screens = new Screens(saves, {
      ride: () => this.ride(COUNTDOWN),
      resume: () => this.resume(),
      restart: () => this.ride(QUICK_COUNTDOWN),
      menu: () => this.menu(),
      share: () => savePicture(this.picture, this.run.time),
      settingsChanged: parts.settingsChanged,
      qualityChanged: parts.qualityChanged,
      click: () => sound.ui('click'),
    });
    this.hints = new Hints(saves.hints);
    this.hints.onDone = (all) => { saves.hints = all; saves.write(); };
    this.run.onCount = (left) => { hud.showCount(String(left)); sound.ui('count'); };
    this.run.onGo = () => { hud.showCount('Go'); sound.ui('go'); };
    this.run.onSplit = (index, time) => {
      hud.showSplit(time, saves.best ? time - saves.best.splits[index]! : null);
      sound.ui('split');
    };
    this.run.onFinish = (time) => {
      sound.ui('go');
      this.sinceFinish = 0;
      // A clean view for the picture and the results.
      stage.visor.wipe();
      this.picture = null;
      track('finish', { seconds: time, crashes: this.run.crashes });
    };
  }

  /** The engine is off in the menu and on the results screen. */
  get engineRunning(): boolean {
    return this.state === 'riding' || this.state === 'paused';
  }

  menu(): void {
    const { sim, stage, sound, input, hud } = this.parts;
    this.state = 'menu';
    this.run.stop();
    input.reset();
    this.place(sim, stage);
    sound.setPaused(false);
    hud.element.hidden = true;
    this.screens.menu();
  }

  ride(countdown: number): void {
    const { sim, stage, sound, input, hud, saves } = this.parts;
    if (this.state === 'menu') track('start');
    else track('restart', { metres: Math.round(stage.weather.s) });
    this.state = 'riding';
    this.screens.hide();
    input.reset();
    this.place(sim, stage);
    sound.setPaused(false);
    this.bestBefore = saves.best;
    const text = saves.best?.ghost ?? '';
    if (text !== this.ghostText) {
      this.ghost = text ? Ghost.load(text) : null;
      this.ghostText = text;
    }
    this.recorder.start();
    this.wasCrashed = false;
    this.lost = 0;
    hud.reset();
    hud.element.hidden = false;
    this.run.start(countdown);
    if (countdown >= 1) {
      hud.showCount(String(Math.ceil(countdown)));
      sound.ui('count');
    }
  }

  private place(sim: BikeSim, stage: Stage): void {
    this.parts.blink();
    sim.goTo(0);
    stage.reset();
    stage.ghost.hide();
  }

  pause(): void {
    if (this.state !== 'riding' || this.run.phase === 'finished') return;
    this.state = 'paused';
    this.parts.input.reset();
    this.parts.sound.setPaused(true);
    this.screens.pause();
  }

  private resume(): void {
    this.state = 'riding';
    this.parts.input.reset();
    this.parts.sound.setPaused(false);
    this.screens.hide();
  }

  /** Esc, P, or Start on the gamepad. */
  escape(): void {
    if (this.state === 'riding') this.pause();
    else if (this.screens.escape()) return;
    else if (this.state === 'paused') this.resume();
    else if (this.state === 'results') this.menu();
  }

  /** Before each physics step: decides what the rider is allowed to do. */
  before(controls: Controls): void {
    // Not between the finish line and the results, or the time would be lost.
    if (this.state === 'riding' && controls.restart && this.run.phase !== 'finished') this.ride(QUICK_COUNTDOWN);
    controls.restart = false;
    if (this.state === 'riding' && this.run.phase === 'riding') return;
    controls.throttle = controls.steer = controls.lean = 0;
    controls.wipe = controls.checkpoint = controls.shiftUp = controls.shiftDown = false;
    // Holds the bike on the slope, or stops it after the finish.
    controls.frontBrake = this.run.phase === 'finished' ? 0.45 : 1;
    controls.rearBrake = this.run.phase === 'finished' ? 0.3 : 1;
  }

  /** After each physics step. */
  after(controls: Controls, dt: number): void {
    const { sim, stage } = this.parts;
    const { run, hintState } = this;
    if (this.state !== 'riding') return;
    const { s } = stage.weather;
    if (run.phase === 'riding') this.recorder.step(run.time, sim.current);
    run.step(s, dt);
    if (run.phase === 'finished') {
      this.sinceFinish += dt;
      if (!this.picture && this.sinceFinish > PICTURE_AT) this.pictureWanted = true;
      if (this.sinceFinish > ROLL_OUT) this.showResults();
      return;
    }
    if (sim.crashed && !this.wasCrashed) {
      run.crashes++;
      track('crash', { metres: Math.round(s) });
    }
    this.wasCrashed = sim.crashed;
    // The bike only knows places it was near. Falling down the mountain must not skip a split.
    sim.checkpoint = run.checkpoint;
    this.lost = s > (run.splits.length + 1) * CHECKPOINT_EVERY + 60 ? this.lost + dt : 0;
    hintState.s = s;
    hintState.speed = sim.current.speed;
    hintState.crashes = run.crashes;
    hintState.dirt = stage.visor.dirt;
    hintState.riding = run.phase === 'riding' && !sim.crashed;
    this.hints.step(controls, hintState, dt);
  }

  private showResults(): void {
    const { run } = this;
    this.state = 'results';
    const isBest = this.parts.saves.finish(run.time, run.splits, () => this.recorder.save());
    this.parts.hud.element.hidden = true;
    this.parts.stage.ghost.hide();
    this.screens.results({ time: run.time, splits: run.splits, crashes: run.crashes, isBest, before: this.bestBefore });
  }

  /** Once per frame, before drawing. */
  frame(): void {
    const { sim, stage, saves, hud, input } = this.parts;
    if (this.state !== 'riding') return;
    hud.update(sim.current.speed, sim.current.gear, this.run.time, saves.settings.miles);
    const visible = saves.settings.ghost && this.ghost !== null && this.run.phase === 'riding';
    if (visible) stage.ghost.show(this.ghost!.at(this.run.time));
    else stage.ghost.hide();

    const hint = this.lost > 1.5 ? 'lost' : this.hints.current;
    if (hint === this.shownHint && input.padConnected === this.shownPad) return;
    this.shownHint = hint;
    this.shownPad = input.padConnected;
    if (hint === 'lost') hud.showHint(['You missed a checkpoint. ', { key: input.padConnected ? 'Y' : 'C' }, ' takes you back']);
    else hud.showHint(this.hints.parts(input.padConnected));
  }

  /** Right after drawing: the only moment when the picture can be copied. */
  drawn(canvas: HTMLCanvasElement): void {
    if (!this.pictureWanted) return;
    this.pictureWanted = false;
    this.picture = drawFinishPicture(canvas, this.run.time, this.run.crashes);
  }
}
