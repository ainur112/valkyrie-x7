// Flight model: lift, induced drag, parasitic drag, thrust, weight, stall, fuel and the touchdown
// test. It is an arcade model with real numbers behind it — the jet stalls when it is flown too
// slowly, sinks when it is too slow to hold a line, burns more fuel the harder it is pushed, and
// settles or breaks on the runway by vertical speed, attitude and gear.
const THREE = window.THREE;
import { AIRBASE, SEA_LEVEL, sampleHeight } from './worldTerrain.js';

const GRAVITY = 9.81;
const MASS = 8200;
const WING_AREA = 38;
const ASPECT = 3.4;
const OSWALD = 0.78;
const THRUST_DRY = 10.5;
const THRUST_REHEAT = 22;
const STALL_AOA = 17.5;
const GROUND_CLEARANCE = 2.3;
const TOUCHDOWN_LIMIT = 4.6;

export const FLIGHT_LIMITS = { stallAoa: STALL_AOA, touchdownLimit: TOUCHDOWN_LIMIT };

export function createFlightState() {
  return {
    position: new THREE.Vector3(),
    velocity: new THREE.Vector3(0, 0, -160),
    pitch: 0,
    roll: 0,
    yaw: 0,
    throttle: 0.72,
    speed: 160,
    verticalSpeed: 0,
    aoa: 2,
    stall: 0,
    buffeting: 0,
    hull: 100,
    fuel: 100,
    gear: 0,
    gearTarget: 0,
    flaps: 0,
    flapsTarget: 0,
    onGround: true,
    crashed: false,
    landed: false,
    brakes: 0,
    g: 1,
  };
}

/** Throttle, reheat and the brake lever: the input side of the model. */
export function updateThrottleAndAfterburner(state, controls, dt) {
  state.throttle = Math.min(1.25, Math.max(0, state.throttle + controls.throttle * dt * 0.62));
  state.brakes = state.onGround ? Math.max(0, state.brakes + controls.brake * dt * 1.9) : Math.max(0, state.brakes - dt * 3);
  state.gearTarget = controls.gear ? 1 : 0;
  state.flapsTarget = controls.flaps ? 1 : 0;
  const rate = dt * (state.gearTarget > state.gear ? 0.42 : 0.62);
  state.gear += Math.sign(state.gearTarget - state.gear) * Math.min(rate, Math.abs(state.gearTarget - state.gear));
  state.flaps += Math.sign(state.flapsTarget - state.flaps) * Math.min(dt * 0.8, Math.abs(state.flapsTarget - state.flaps));
  return state.throttle > 1 ? (state.throttle - 1) / 0.25 : 0;
}

/** Lift and drag coefficients from angle of attack, flaps and gear, where stall lives. */
export function applyFlapsAndGearDrag(state) {
  let cd = 0.038 + state.flaps * 0.055 + state.gear * 0.032 + state.brakes * 0.05;
  let clMax = 1.24 + state.flaps * 0.34 + state.gear * 0.04;
  return {
    drag: cd,
    clMax,
    stallAoa: STALL_AOA + state.flaps * 2.4,
  };
}

/** Angle of attack, stall factor and the buffeting that tells the pilot about it. */
export function checkStallCondition(state, elapsed) {
  const forward = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(state.pitch, state.yaw, state.roll, 'YXZ'));
  const speed = Math.max(state.velocity.length(), 0.5);
  const sink = state.velocity.y / speed;
  const flightPath = Math.asin(Math.max(-1, Math.min(1, sink)));
  state.aoa = THREE.MathUtils.radToDeg(state.pitch - flightPath) + state.flaps * 2.6;
  const limit = STALL_AOA + state.flaps * 2.4;
  const excess = state.aoa - limit;
  state.stall = excess > 0 ? Math.min(1, 0.25 + excess / 12) : 0;
  state.buffeting = state.stall > 0 ? (Math.sin(elapsed * 31) + Math.sin(elapsed * 17.3)) * 0.5 * state.stall : 0;
  return { forward, speed, flightPath };
}

/** Forces on the airframe for one step; returns the accelerations the integrator applies. */
export function computeAerodynamics(state, controls, step, elapsed, scene) {
  const stallInfo = checkStallCondition(state, elapsed);
  const { drag: cd0, clMax, stallAoa } = applyFlapsAndGearDrag(state);
  const altitude = state.position.y - SEA_LEVEL;
  const density = Math.max(0.22, 1.225 * Math.exp(-Math.max(0, altitude) / 8600));
  const q = 0.5 * density * stallInfo.speed * stallInfo.speed;
  const authority = Math.min(1.35, Math.max(0.12, stallInfo.speed / 150));

  // Attitude follows the stick with authority from airspeed; the stall takes the nose down.
  state.pitch += controls.pitch * 0.42 * authority * step;
  state.roll += controls.roll * 2.0 * authority * step;
  state.yaw += controls.yaw * 0.55 * authority * step;
  if (state.stall > 0) state.pitch -= 0.62 * state.stall * step;
  state.roll *= 1 - Math.min(0.6, 0.12 * step);
  if (Math.abs(controls.roll) < 0.06) state.roll += -state.roll * Math.min(1, 0.9 * step);
  state.pitch = THREE.MathUtils.clamp(state.pitch, -1.32, 1.32);

  const aoA = THREE.MathUtils.degToRad(state.aoa);
  const cl = state.stall > 0
    ? clMax * (1 - 0.55 * state.stall)
    : THREE.MathUtils.clamp(state.aoa * 0.075, -clMax * 0.6, clMax);
  const induced = (cl * cl) / (Math.PI * ASPECT * OSWALD);

  const lift = (q * WING_AREA * cl) / MASS;
  const drag = (q * WING_AREA * (cd0 + induced)) / MASS;
  const reheat = state.throttle > 1 ? (state.throttle - 1) / 0.25 : 0;
  const thrust = state.fuel > 0 ? THRUST_DRY * Math.min(1, state.throttle) + THRUST_REHEAT * reheat : 0;

  const orientation = new THREE.Euler(state.pitch + state.buffeting * 0.01, state.yaw, state.roll, 'YXZ');
  const up = new THREE.Vector3(0, 1, 0).applyEuler(orientation);
  const forward = stallInfo.forward;

  const acceleration = new THREE.Vector3(0, -GRAVITY, 0);
  acceleration.addScaledVector(up, lift);
  acceleration.addScaledVector(forward, thrust - drag);
  state.g = 1 + lift / GRAVITY - 1;

  return { acceleration, forward, lift, thrust, drag, stallAoa, cl };
}

/** Fuel burn follows throttle and reheat, and an empty tank kills the thrust. */
export function consumeFuel(state, step, reheat) {
  if (state.fuel <= 0) return 0;
  const burn = (0.1 + state.throttle * 0.5 + reheat * 0.75) * step;
  state.fuel = Math.max(0, state.fuel - burn);
  return burn;
}

/**
 * Touchdown, rollout and impact. Returns what happened this step so the caller can shake the
 * screen, throw debris and score the sortie.
 */
export function evaluateLandingOrCrash(state, scene, elapsed) {
  const ground = sampleHeight(scene, state.position.x, state.position.z);
  const wheels = state.position.y - GROUND_CLEARANCE;
  const events = { touchdown: false, crash: false, gearUp: state.gear < 0.6 };

  if (wheels > ground) {
    state.onGround = false;
    return events;
  }

  state.position.y = ground + GROUND_CLEARANCE;
  if (state.position.y < SEA_LEVEL + GROUND_CLEARANCE && ground < SEA_LEVEL - 4) {
    if (state.velocity.y < -8) return crashLanding(state, events, 'water');
    state.position.y = SEA_LEVEL + GROUND_CLEARANCE;
  }

  const ontoRunway = Math.abs(state.position.x - AIRBASE.x) < AIRBASE.width / 2 + 6
    && Math.abs(state.position.z - AIRBASE.z) < AIRBASE.length / 2;

  if (!state.onGround) {
    state.onGround = true;
    const sink = Math.abs(state.velocity.y);
    const flared = Math.abs(state.pitch) < 0.26;
    if (state.crashed) return events;
    if (state.gear < 0.6 || sink > 13) {
      return crashLanding(state, events, state.gear < 0.6 ? 'belly' : 'hard');
    }
    events.touchdown = true;
    events.sink = sink;
    state.velocity.y = 0;
    state.landed = ontoRunway;
    if (sink > TOUCHDOWN_LIMIT || !flared) {
      state.hull = Math.max(1, state.hull - (sink > TOUCHDOWN_LIMIT ? 22 : 9));
      events.hard = true;
      if (!ontoRunway) state.landed = false;
    }
  }

  // Rolling: the wing keeps making lift, so the nose is held down and the jet only flies again
  // when it is fast enough and the pilot pulls.
  state.pitch *= 0.995;
  if (Math.hypot(state.velocity.x, state.velocity.z) < 62) state.velocity.y = 0;
  state.velocity.y = Math.min(0, state.velocity.y);
  const friction = state.brakes * 1.6 + (ontoRunway ? 0.16 : 0.9);
  const rollSpeed = Math.hypot(state.velocity.x, state.velocity.z);
  if (rollSpeed > 0.01) {
    const drop = Math.min(rollSpeed, friction * GRAVITY * 0.55 * Math.min(1, 26 / Math.max(1, rollSpeed)) * 0.9);
    const scale = Math.max(0, 1 - drop / rollSpeed);
    state.velocity.x *= scale;
    state.velocity.z *= scale;
    if (!ontoRunway && rollSpeed > 16 && state.hull > 0) {
      state.hull = Math.max(0, state.hull - 7 * 0.016);
    }
  }
  state.roll *= 0.9;
  return events;
}

function crashLanding(state, events, cause) {
  if (state.crashed) return events;
  state.crashed = true;
  state.hull = 0;
  events.crash = true;
  events.cause = cause;
  state.velocity.multiplyScalar(0.28);
  state.throttle = 0;
  return events;
}

/** Step the whole model: one physics frame, at most 40 ms of it. */
export function stepFlight(state, controls, delta, elapsed, scene) {
  const step = Math.min(0.04, delta);
  if (step <= 0) return null;
  if (state.crashed) {
    state.velocity.multiplyScalar(1 - Math.min(1, step * 2.4));
    state.position.addScaledVector(state.velocity, step);
    state.position.y = Math.max(state.position.y, sampleHeight(scene, state.position.x, state.position.z) + 0.9);
    return { events: { touchdown: false, crash: false } };
  }

  const reheat = updateThrottleAndAfterburner(state, controls, step);
  consumeFuel(state, step, reheat);
  const aerodynamics = computeAerodynamics(state, controls, step, elapsed, scene);
  state.velocity.addScaledVector(aerodynamics.acceleration, step);
  state.position.addScaledVector(state.velocity, step);
  state.verticalSpeed = state.velocity.y;
  state.speed = state.velocity.length();

  const ceiling = sampleHeight(scene, state.position.x, state.position.z) + 40;
  if (state.position.y > ceiling) {
    state.position.y = Math.min(state.position.y, 4200);
  }
  const events = evaluateLandingOrCrash(state, scene, elapsed);
  return { events, aerodynamics };
}
