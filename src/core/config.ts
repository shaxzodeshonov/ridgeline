/**
 * Every tuning number in the game lives here and shows up in the debug panel.
 * Units: metres, kilograms, seconds, newtons, unless the name says otherwise.
 */

/** Fixed by design, not tuning: changing these changes every recorded run. */
export const PHYSICS_HZ = 120;
export const PHYSICS_DT = 1 / PHYSICS_HZ;
export const MAX_STEPS_PER_FRAME = 5;

export const config = {
  input: {
    /** Time a key is held until the steering is full, and the time back to the centre. */
    steerRampMs: 400,
    steerReturnMs: 150,
    /** Above 1, a tap steers only a little and holding the key steers more and more. */
    steerCurve: 1.5,
    stickDeadzone: 0.12,
    triggerDeadzone: 0.04,
    /** Holding Y this long restarts the run; a shorter press goes to the checkpoint. */
    holdToRestartMs: 500,
    /** Phones: how far the thumb moves for full steering, in screen points. */
    touchRadius: 58,
    /** Phones: up and down on the stick is ignored until this far, so steering alone never leans. */
    touchLeanDeadzone: 0.45,
    /** Phones: above 1, small thumb moves steer more gently. */
    touchSteerCurve: 1.4,
    /** Phones: how hard the Brake button pulls the front brake. The rear brake gets all of it. */
    touchFrontBrake: 0.7,
  },
  /** Riding help. The player sets `amount` in the settings, the rest says what full help means. */
  help: {
    amount: 0.8,
    /** Share of the steering that follows the trail by itself. */
    follow: 0.5,
    /** Share of the player's own steering taken away, so a key press is gentler. */
    soften: 0.4,
    /** How much the edge of the trail holds the bike back. */
    edgeGuard: 1,
    /** Share of the steering that turns back to the trail from the edge and beyond. */
    wayBack: 2,
    /** The help eases the speed down to this beside the trail, in m/s. */
    offTrailSpeed: 14,
    /** Share of the grip used in corners before the help slows the bike down. */
    cornerGrip: 0.55,
    /** Brake per m/s too fast. */
    brake: 0.15,
  },
  /** For the player's comfort, not for tuning the bike. */
  comfort: {
    /** 0 = none, 1 = full. */
    cameraShake: 1,
    /** 1 keeps the horizon level, 0 lets the head follow the bike. */
    horizonLock: 0,
    /** Degrees from left to right on a 16:9 screen, standing still. */
    fieldOfView: 85,
  },
  body: {
    /** Bike 110 + rider 75. */
    mass: 185,
    wheelbase: 1.48,
    frontWheelRadius: 0.35,
    rearWheelRadius: 0.34,
    /** Above the ground, standing still. */
    centreOfMassHeight: 0.75,
    eyeHeight: 1.55,
    /** kg·m². How hard it is to turn the bike left/right and nose up/down. */
    turnInertia: 40,
    rollInertia: 16,
    /** Share of the real weight shift under throttle and brakes. Lower = fewer wheelies. */
    weightShift: 0.75,
    /** How far leaning forward or back moves the centre of mass. */
    riderShift: 0.1,
    /** How well the rider keeps the bike level on one wheel. 0 = backflips. */
    balanceHelp: 1,
  },
  suspension: {
    travel: 0.3,
    spring: 9000,
    compressionDamping: 800,
    reboundDamping: 1500,
    /** Extra force at the very end of the travel. */
    bumpStop: 14000,
    /** Share of the bump stop force given back on the way out. Higher = bouncier landings. */
    bumpStopReturn: 0.25,
  },
  engine: {
    idleRpm: 1800,
    limitRpm: 11000,
    /** N·m at the best rpm. */
    peakTorque: 48,
    peakRpm: 7500,
    /** Share of the peak torque left at idle and at the limiter. */
    idleTorqueShare: 0.6,
    limitTorqueShare: 0.8,
    /** N·m of braking at the rev limit with the throttle closed. */
    engineBrake: 9,
    /** kg·m². Engine parts that spin with the crank. */
    crankInertia: 0.003,
    wheelInertia: 0.7,
    /** Rpm where the clutch slips when pulling away at full throttle. */
    clutchRpm: 5500,
    /** 1 = the bike shifts for you, 0 = Q and E. */
    automaticGears: 1,
    upshiftRpm: 9800,
    downshiftRpm: 5000,
    shiftCutMs: 90,
    gear1: 32.6,
    gear2: 23,
    gear3: 17.8,
    gear4: 14,
    gear5: 11.5,
  },
  steering: {
    maxLeanDeg: 48,
    /** Time to reach a new lean when slow, and how much longer it takes at 34 m/s. */
    leanSeconds: 0.25,
    leanSlowdownAtSpeed: 0.6,
    /** 1 = lean only as far as the tyres can hold. Higher = lean further and run wide. */
    leanBeyondGrip: 1,
    /** Below this speed the handlebars steer directly. */
    slowSpeed: 4,
    slowSteerDeg: 30,
    handlebarLimitDeg: 42,
    /** Time for the front wheel to bring the bike to a new turn rate. */
    turnSeconds: 0.09,
    /** Share of the missing turning force the rider's body adds when the front tyre cannot. */
    riderTurnHelp: 0.6,
  },
  tyres: {
    /** How much the rear wheel spins faster than the ground when grip peaks. */
    peakSlipRatio: 0.16,
    peakSlipDeg: 9,
    /** Share of the grip left when sliding far past the limit. Higher = easier to save slides. */
    slideGrip: 0.8,
    /** How gradually grip fades, in multiples of the peak slip. */
    slideFade: 2.5,
    /** Slide angle where the rider starts to steer against it, and how firmly. */
    slideAngleDeg: 18,
    slideHelp: 3,
    /** The rider eases the throttle at this much wheelspin. Higher = longer, wilder slides.
     * This and the slide angle are for packed dirt, and grow on slippery ground. */
    wheelspinLimit: 0.35,
  },
  brakes: {
    frontForce: 2600,
    rearForce: 900,
    /** How close to locking the rider holds the front brake. */
    frontSkill: 0.93,
  },
  grip: {
    packed: 0.85,
    loose: 0.6,
    mud: 0.4,
    rock: 0.5,
    roots: 0.35,
    puddle: 0.45,
  },
  /** Rolling drag as a share of the weight on the wheel. */
  drag: {
    packed: 0.015,
    loose: 0.04,
    mud: 0.1,
    rock: 0.015,
    roots: 0.02,
    puddle: 0.22,
    /** Drag is full from this speed up, and lighter below it. */
    fullAtSpeed: 6,
    /** Air drag in N per (m/s)². */
    air: 0.42,
  },
  air: {
    /** How strongly each control turns the bike in the air, rad/s². */
    riderPitch: 7,
    throttlePitch: 1.2,
    brakePitch: 2.5,
    pitchDamping: 2,
    /** 0 = no help, 1 = the bike turns itself to match the landing. */
    landingHelp: 0.5,
    maxLeanDeg: 20,
  },
  crash: {
    objectSpeed: 5,
    leanDeg: 65,
    landingAngleDeg: 40,
    landingSpeed: 11,
    tumbleSeconds: 1.2,
    checkpointRadius: 6,
  },
  run: {
    countdownSeconds: 3,
    /** Before you can ride after pressing R. The roadmap allows 1 second in all. */
    restartSeconds: 0.5,
  },
  camera: {
    /** Added to the field of view at top speed. */
    speedFov: 10,
    leanFollow: 0.6,
    pitchFollow: 0.5,
    neckHz: 6,
    lookIntoCornerDeg: 12,
    /** Looks down a little, so the handlebars are in view. */
    lookDownDeg: 10,
    /** Metres of shake at full strength. */
    engineShake: 0.0015,
    groundShake: 0.006,
    landingShake: 0.05,
  },
  weather: {
    /** Share of the grip that dry ground loses when soaked. */
    wetGripLoss: 0.15,
    /** Side push in newtons per (m/s) of wind. */
    windPush: 34,
    /** Degrees a gust tips the bike over for each m/s of side wind. The player leans against it. */
    windLeanDeg: 0.7,
    /** Seconds between mud spots on the visor at full spray, and drops in full rain. */
    mudSeconds: 0.26,
    dropSeconds: 0.05,
    /** Seconds for one wipe. */
    wipeSeconds: 0.55,
    /** Seconds with mud on the visor until the rider wipes it without being asked. */
    autoWipeSeconds: 5,
  },
  sound: {
    volume: 0.8,
    /** Loudness of each group. */
    engine: 0.75,
    tyres: 0.5,
    rider: 0.45,
    weather: 0.5,
    ui: 0.6,
    shift: 0.5,
    pops: 0.6,
    /** The helmet takes away everything above this. */
    helmetHz: 5000,
    /** How fast the sound follows the throttle. */
    loadSmoothMs: 60,
    /** Seconds for the rider to get out of breath, and to calm down again. */
    effortRiseSeconds: 5,
    effortFallSeconds: 14,
    crashMuffleHz: 250,
  },
};

export type Config = typeof config;

/** Slider limits for the debug panel: [min, max, step]. */
export const configRanges: {
  [G in keyof Config]: { [K in keyof Config[G]]: readonly [number, number, number] };
} = {
  input: {
    steerRampMs: [0, 1000, 10],
    steerReturnMs: [0, 500, 10],
    steerCurve: [1, 3, 0.1],
    stickDeadzone: [0, 0.4, 0.01],
    triggerDeadzone: [0, 0.3, 0.01],
    holdToRestartMs: [200, 1500, 50],
    touchRadius: [30, 120, 2],
    touchLeanDeadzone: [0, 0.9, 0.05],
    touchSteerCurve: [1, 3, 0.1],
    touchFrontBrake: [0, 1, 0.05],
  },
  help: {
    amount: [0, 1, 0.05],
    follow: [0, 1.5, 0.05],
    soften: [0, 0.8, 0.05],
    edgeGuard: [0, 1, 0.05],
    wayBack: [0, 2.5, 0.05],
    offTrailSpeed: [5, 35, 1],
    cornerGrip: [0.3, 1.2, 0.05],
    brake: [0, 0.5, 0.01],
  },
  comfort: {
    cameraShake: [0, 1, 0.05],
    horizonLock: [0, 1, 0.05],
    fieldOfView: [60, 110, 1],
  },
  body: {
    mass: [100, 300, 5],
    wheelbase: [1.2, 1.8, 0.01],
    frontWheelRadius: [0.25, 0.45, 0.01],
    rearWheelRadius: [0.25, 0.45, 0.01],
    centreOfMassHeight: [0.5, 1.1, 0.01],
    eyeHeight: [1.2, 1.9, 0.01],
    turnInertia: [15, 100, 1],
    rollInertia: [5, 50, 1],
    weightShift: [0, 1.2, 0.05],
    riderShift: [0, 0.25, 0.01],
    balanceHelp: [0, 2, 0.05],
  },
  suspension: {
    travel: [0.15, 0.4, 0.01],
    spring: [4000, 25000, 250],
    compressionDamping: [0, 2500, 20],
    reboundDamping: [0, 2500, 20],
    bumpStop: [0, 30000, 500],
    bumpStopReturn: [0, 1, 0.05],
  },
  engine: {
    idleRpm: [1000, 3000, 50],
    limitRpm: [7000, 14000, 100],
    peakTorque: [15, 100, 1],
    peakRpm: [4000, 10000, 100],
    idleTorqueShare: [0.1, 1, 0.05],
    limitTorqueShare: [0.1, 1, 0.05],
    engineBrake: [0, 30, 0.5],
    crankInertia: [0, 0.01, 0.0005],
    wheelInertia: [0.3, 2, 0.05],
    clutchRpm: [2000, 9000, 100],
    automaticGears: [0, 1, 1],
    upshiftRpm: [6000, 13000, 100],
    downshiftRpm: [2000, 8000, 100],
    shiftCutMs: [0, 300, 10],
    gear1: [15, 45, 0.1],
    gear2: [12, 35, 0.1],
    gear3: [10, 28, 0.1],
    gear4: [8, 24, 0.1],
    gear5: [6, 20, 0.1],
  },
  steering: {
    maxLeanDeg: [20, 60, 1],
    leanSeconds: [0.1, 1, 0.01],
    leanSlowdownAtSpeed: [0, 3, 0.05],
    leanBeyondGrip: [0.7, 1.6, 0.05],
    slowSpeed: [1, 8, 0.25],
    slowSteerDeg: [10, 45, 1],
    handlebarLimitDeg: [20, 60, 1],
    turnSeconds: [0.03, 0.5, 0.01],
    riderTurnHelp: [0, 1, 0.05],
  },
  tyres: {
    peakSlipRatio: [0.05, 0.4, 0.01],
    peakSlipDeg: [3, 20, 0.5],
    slideGrip: [0.5, 1, 0.01],
    slideFade: [0.5, 8, 0.1],
    slideAngleDeg: [5, 60, 1],
    slideHelp: [0, 10, 0.25],
    wheelspinLimit: [0.1, 3, 0.05],
  },
  brakes: {
    frontForce: [500, 5000, 50],
    rearForce: [200, 3000, 50],
    frontSkill: [0.5, 1, 0.01],
  },
  grip: {
    packed: [0.1, 1.5, 0.01],
    loose: [0.1, 1.5, 0.01],
    mud: [0.1, 1.5, 0.01],
    rock: [0.1, 1.5, 0.01],
    roots: [0.1, 1.5, 0.01],
    puddle: [0.1, 1.5, 0.01],
  },
  drag: {
    packed: [0, 0.5, 0.005],
    loose: [0, 0.5, 0.005],
    mud: [0, 0.5, 0.005],
    rock: [0, 0.5, 0.005],
    roots: [0, 0.5, 0.005],
    puddle: [0, 0.5, 0.005],
    fullAtSpeed: [1, 20, 0.5],
    air: [0, 2, 0.02],
  },
  air: {
    riderPitch: [0, 20, 0.5],
    throttlePitch: [0, 8, 0.1],
    brakePitch: [0, 10, 0.1],
    pitchDamping: [0, 8, 0.1],
    landingHelp: [0, 1, 0.05],
    maxLeanDeg: [0, 60, 1],
  },
  crash: {
    objectSpeed: [1, 20, 0.5],
    leanDeg: [50, 90, 1],
    landingAngleDeg: [15, 90, 1],
    landingSpeed: [5, 25, 0.5],
    tumbleSeconds: [0.2, 4, 0.1],
    checkpointRadius: [2, 20, 1],
  },
  run: {
    countdownSeconds: [0, 5, 0.5],
    restartSeconds: [0, 1, 0.05],
  },
  camera: {
    speedFov: [0, 25, 1],
    leanFollow: [0, 1, 0.05],
    pitchFollow: [0, 1, 0.05],
    neckHz: [1, 15, 0.5],
    lookIntoCornerDeg: [0, 30, 1],
    lookDownDeg: [-5, 25, 1],
    engineShake: [0, 0.01, 0.0005],
    groundShake: [0, 0.03, 0.001],
    landingShake: [0, 0.2, 0.01],
  },
  weather: {
    wetGripLoss: [0, 0.6, 0.01],
    windPush: [0, 120, 1],
    windLeanDeg: [0, 3, 0.05],
    mudSeconds: [0.02, 2, 0.02],
    dropSeconds: [0.01, 1, 0.01],
    wipeSeconds: [0.2, 1.5, 0.05],
    autoWipeSeconds: [1, 60, 1],
  },
  sound: {
    volume: [0, 1, 0.01],
    engine: [0, 1.5, 0.05],
    tyres: [0, 1.5, 0.05],
    rider: [0, 1.5, 0.05],
    weather: [0, 1.5, 0.05],
    ui: [0, 1.5, 0.05],
    shift: [0, 1.5, 0.05],
    pops: [0, 1.5, 0.05],
    helmetHz: [500, 16000, 100],
    loadSmoothMs: [5, 400, 5],
    effortRiseSeconds: [0.5, 30, 0.5],
    effortFallSeconds: [0.5, 60, 0.5],
    crashMuffleHz: [80, 2000, 10],
  },
};
