// Boot, camera, input and the frame loop. The game starts on a sortie board, flies a real flight
// model, and can be pinned to a fixed scene with ?shot=1..4 for the screenshot passes.
const THREE = window.THREE;

import {
  AIRBASE, buildLighting, createOceanAndSkyShader, generateArchipelagoHeightmap,
  buildIlluminatedRunway, sampleHeight, setLightingPreset, spawnVolumetricClouds,
} from './worldTerrain.js';
import { buildOriginalTwinJet, animateControlSurfaces, setLandingGearDeployment, updateNavLightsAndExhaust } from './aircraftBuilder.js';
import { createFlightState, stepFlight } from './flightPhysics.js';
import {
  checkWaypointCapture, computeSortieGrade, getAvailableSorties, loadSortieMission,
  unloadSortieMission, updateTargetRings,
} from './missions.js';
import { createHud, renderAvionicsHud } from './hudRenderer.js';
import {
  initWebAudioEngine, playRingCaptureChime, playStallAlarm, playTouchdownImpact,
  updateTurbineAndWindAudio,
} from './audioEngine.js';

const viewport = document.getElementById('viewport');
const hudCanvas = document.getElementById('hud');
const boot = document.getElementById('boot');
const statusLine = document.getElementById('status');

const renderer = new THREE.WebGLRenderer({ canvas: viewport, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 1.2, 22000);
const hud = createHud(hudCanvas);

const flight = createFlightState();
const controls = { pitch: 0, roll: 0, yaw: 0, throttle: 0, brake: 0, gear: true, flaps: false };
const pointer = { x: 0, y: 0, active: false };
const keys = new Set();
const shotQuery = Number(new URLSearchParams(location.search).get('shot') ?? 0);

let jet = null;
let mission = null;
let sorties = [];
let elapsed = 0;
let view = 'chase';
let state = 'boot';
let lastFrame = performance.now();
let shake = 0;
let flash = 0;
let debris = null;
let result = null;

function sizeRenderer() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  hud.resize(width, height, Math.min(2, window.devicePixelRatio || 1));
}

function populateSortieBoard() {
  const list = document.getElementById('sortie-list');
  list.textContent = '';
  sorties.forEach((sortie) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.innerHTML = `<b>${sortie.id} · ${sortie.name}</b><span>${sortie.brief}</span>`;
    button.addEventListener('click', () => startSortie(sortie.id));
    list.append(button);
  });
}

/** Puts the jet on a sortie's start line, nose along the briefed heading, at flying speed. */
function placeJetOnLine(start) {
  flight.position.set(start.x, sampleHeight(scene, start.x, start.z) + (start.y || 260), start.z);
  flight.yaw = THREE.MathUtils.degToRad(-start.heading);
  flight.pitch = start.pitch ?? 0.02;
  flight.roll = 0;
  flight.throttle = 0.78;
  flight.speed = start.speed;
  flight.velocity.set(0, 0, -start.speed).applyEuler(new THREE.Euler(0, flight.yaw, 0, 'YXZ'));
  flight.fuel = start.fuel;
  flight.hull = 100;
  flight.gear = 0;
  flight.flaps = 0;
  flight.onGround = false;
  camera.position.copy(flight.position).add(new THREE.Vector3(0, 6, 26));
}

export function setMissionState(next) {
  state = next;
  statusLine.textContent = next === 'flying' ? 'Flight in progress' : next;
}

export function startSortie(id) {
  const sortie = sorties.find((entry) => entry.id === id);
  if (!sortie) return;
  if (mission) unloadSortieMission(scene, mission);
  initWebAudioEngine();
  mission = loadSortieMission(scene, sortie, placeJetOnLine);
  result = null;
  elapsed = 0;
  shake = 0;
  flash = 0;
  debris = null;
  boot.classList.add('hidden');
  setMissionState('flying');
  const approach = sortie.key === 'approach';
  controls.gear = approach;
  controls.flaps = approach;
  flight.gear = approach ? 1 : 0;
  flight.flaps = approach ? 1 : 0;
  if (approach) flight.throttle = 0.52;
  setLightingPreset(scene, sortie.key === 'canyon' ? 'sunset' : sortie.key === 'recon' ? 'noon' : 'storm');
}

export function bindFlightControls() {
  window.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    keys.add(key);
    if (key === 'c') switchCameraMode();
    if (key === 'g') controls.gear = !controls.gear;
    if (key === 'f') controls.flaps = !controls.flaps;
    if (key === 'r' && mission) startSortie(mission.id);
    if (['1', '2', '3'].includes(key) && state !== 'shot' && state !== 'boot') startSortie(Number(key));
    if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) event.preventDefault();
  });
  window.addEventListener('keyup', (event) => keys.delete(event.key.toLowerCase()));
  window.addEventListener('blur', () => keys.clear());

  viewport.addEventListener('pointermove', (event) => {
    pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
    pointer.y = (event.clientY / window.innerHeight) * 2 - 1;
    pointer.active = true;
  });
  viewport.addEventListener('pointerdown', () => {
    pointer.active = true;
    initWebAudioEngine();
  });
  viewport.addEventListener('pointerleave', () => {
    pointer.active = false;
    pointer.x = 0;
    pointer.y = 0;
  });
}

export function switchCameraMode() {
  view = view === 'chase' ? 'cockpit' : 'chase';
  statusLine.textContent = view === 'cockpit' ? 'Cockpit view' : 'Chase view';
}

/** Stick, throttle, rudder and brakes from the keyboard, or the mouse yoke when it is over the view. */
function readControls() {
  // Positive stick is nose up and bank left, so the arrows and the yoke (nose down on push) agree.
  const pitchKey = (keys.has('arrowup') ? 1 : 0) - (keys.has('arrowdown') ? 1 : 0);
  const rollKey = (keys.has('arrowleft') ? 1 : 0) - (keys.has('arrowright') ? 1 : 0);
  const yokePitch = pointer.active ? -pointer.y * 2 : 0;
  const yokeRoll = pointer.active ? -pointer.x * 2.4 : 0;

  controls.pitch = THREE.MathUtils.clamp(pitchKey + yokePitch, -1, 1);
  controls.roll = THREE.MathUtils.clamp(rollKey + yokeRoll, -1, 1);
  controls.yaw = (keys.has('e') ? 1 : 0) - (keys.has('q') ? 1 : 0);
  controls.throttle = (keys.has('w') ? 1 : 0) - (keys.has('s') ? 1 : 0);
  controls.brake = keys.has('x') ? 1 : 0;
}

/** Camera rides behind and above the jet with lag, or sits in the cockpit on the pilot's eye. */
function updateCamera(delta) {
  const forward = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(flight.pitch, flight.yaw, flight.roll, 'YXZ'));
  if (view === 'cockpit') {
    const eye = new THREE.Vector3(0, 1.16, -4.35).applyEuler(new THREE.Euler(flight.pitch, flight.yaw, flight.roll, 'YXZ')).add(flight.position);
    camera.position.lerp(eye, Math.min(1, delta * 18));
    camera.up.set(0, 1, 0).applyEuler(new THREE.Euler(0, 0, flight.roll));
    camera.lookAt(camera.position.clone().addScaledVector(forward, 120));
  } else {
    const desired = flight.position.clone()
      .add(new THREE.Vector3(0, 3.5, 16.5).applyEuler(new THREE.Euler(flight.pitch * 0.55, flight.yaw, flight.roll * 0.55, 'YXZ')));
    const ground = sampleHeight(scene, desired.x, desired.z) + 3.2;
    if (desired.y < ground) desired.y = ground;
    camera.position.lerp(desired, Math.min(1, delta * 4.6));
    camera.up.set(0, 1, 0);
    camera.lookAt(flight.position.clone().addScaledVector(forward, 46).add(new THREE.Vector3(0, 2.4, 0)));
  }
  if (shake > 0.001) {
    camera.position.x += Math.sin(elapsed * 47) * shake * 2.4;
    camera.position.y += Math.cos(elapsed * 39) * shake * 2.4;
    shake *= 1 - Math.min(1, delta * 1.6);
  }
}

function spawnDebris(position) {
  const count = 220;
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  const velocities = [];
  for (let index = 0; index < count; index += 1) {
    positions[index * 3] = position.x;
    positions[index * 3 + 1] = position.y;
    positions[index * 3 + 2] = position.z;
    const angle = index * 2.399;
    velocities.push(new THREE.Vector3(Math.cos(angle) * (6 + (index % 17)), 4 + (index % 23), Math.sin(angle) * (6 + (index % 13))));
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({ color: '#ffb15c', size: 1.6, transparent: true, opacity: 0.9 }));
  points.userData.velocities = velocities;
  scene.add(points);
  return points;
}

function updateDebris(delta) {
  if (!debris) return;
  const positions = debris.geometry.attributes.position;
  debris.userData.velocities.forEach((velocity, index) => {
    velocity.y -= 9.81 * delta;
    positions.setXYZ(index, positions.getX(index) + velocity.x * delta, Math.max(0, positions.getY(index) + velocity.y * delta), positions.getZ(index) + velocity.z * delta);
  });
  positions.needsUpdate = true;
}

/** The HUD's data: the flight model, the sortie and the projected next gate. */
function hudData() {
  const next = mission && !mission.complete ? mission.rings[mission.captured] : null;
  const target = { screen: null, distance: 0 };
  if (next) {
    const spot = new THREE.Vector3(next.x, next.y, next.z);
    target.distance = spot.distanceTo(flight.position);
    const projected = spot.clone().project(camera);
    target.screen = {
      x: (projected.x * 0.5 + 0.5) * hud.size.width,
      y: (-projected.y * 0.5 + 0.5) * hud.size.height,
      width: hud.size.width,
      height: hud.size.height,
    };
    target.onScreen = projected.z < 1 && Math.abs(projected.x) < 0.98 && Math.abs(projected.y) < 0.98;
  }
  const radar = [];
  const bearingTo = (x, z) => Math.atan2(x - flight.position.x, -(z - flight.position.z));
  if (next) radar.push({ bearing: bearingTo(next.x, next.z), distance: target.distance, kind: 'gate' });
  radar.push({ bearing: bearingTo(AIRBASE.x, AIRBASE.z), distance: Math.hypot(AIRBASE.x - flight.position.x, AIRBASE.z - flight.position.z), kind: 'field' });
  mission?.rings.forEach((ring, index) => {
    if (index <= mission.captured) return;
    radar.push({ bearing: bearingTo(ring.x, ring.z), distance: Math.hypot(ring.x - flight.position.x, ring.z - flight.position.z), kind: 'gate' });
  });
  const glide = mission?.glideslope ? glideDeviation() : null;
  return {
    glide,
    speed: flight.speed * 1.94384,
    altitude: Math.max(0, flight.position.y) * 3.28084,
    heading: ((THREE.MathUtils.radToDeg(-flight.yaw) % 360) + 360) % 360,
    pitch: flight.pitch,
    roll: flight.roll,
    throttle: flight.throttle,
    fuel: flight.fuel,
    hull: flight.hull,
    gear: flight.gear,
    flaps: flight.flaps,
    brakes: flight.brakes,
    stall: flight.stall,
    g: flight.g,
    camera: view,
    elapsed,
    sortie: mission ?? { id: 0, name: 'free flight' },
    objective: mission ? mission.objective(mission) : 'Fly',
    gates: mission?.captured ?? 0,
    gateTotal: mission?.rings.length ?? 0,
    distance: target.distance,
    target: next ? target : null,
    radar,
  };
}

/** How steep the strip 400 m ahead sits below the jet, against the 3 degree approach the field wants. */
function glideDeviation() {
  const aimY = AIRBASE.elevation + 3;
  const threshold = AIRBASE.z + AIRBASE.length / 2;
  const aimZ = THREE.MathUtils.clamp(
    Math.min(flight.position.z - 400, threshold),
    AIRBASE.z - AIRBASE.length / 2,
    threshold,
  );
  const horizontal = Math.max(120, Math.hypot(AIRBASE.x - flight.position.x, aimZ - flight.position.z));
  const angle = THREE.MathUtils.radToDeg(Math.atan2(flight.position.y - aimY, horizontal));
  return { angle, deviation: angle - 3, range: horizontal };
}

function finishSortie(why) {
  if (!mission || mission.finished) return;
  mission.finished = true;
  result = { ...computeSortieGrade(mission, flight, elapsed), why };
  setMissionState('result');
}

/** One simulated frame: controls, physics, gates, effects. */
function simulate(delta) {
  readControls();
  const previous = flight.position.clone();
  const outcome = stepFlight(flight, controls, delta, elapsed, scene);
  const burn = Math.max(0, Math.min(1, (flight.throttle - 0.8) * 1.6));
  animateControlSurfaces(jet, { aileron: controls.roll, elevator: controls.pitch, rudder: controls.yaw, burn });
  updateNavLightsAndExhaust(jet, { burn }, elapsed);
  setLandingGearDeployment(jet, flight.gear);
  jet.position.copy(flight.position);
  jet.quaternion.setFromEuler(new THREE.Euler(flight.pitch, flight.yaw, flight.roll, 'YXZ'));

  if (mission) {
    updateTargetRings(mission, elapsed, flight.position);
    if (checkWaypointCapture(mission, previous, flight)) {
      playRingCaptureChime(mission.captured);
      flash = Math.min(0.5, flash + 0.25);
      statusLine.textContent = `Gate ${mission.captured} of ${mission.rings.length}`;
    }
    if (mission.complete && mission.key !== 'approach') finishSortie('gates cleared');
  }

  const events = outcome?.events;
  if (events?.touchdown) {
    playTouchdownImpact(events.hard ? 3 : 1);
    shake = events.hard ? 0.9 : 0.32;
    if (flight.landed) finishSortie(events.hard ? 'hard landing' : 'touchdown');
  }
  if (events?.crash) {
    shake = 2.2;
    flash = 0.8;
    debris = spawnDebris(flight.position);
    playTouchdownImpact(6);
    if (mission) finishSortie(`crash (${events.cause})`);
  }
  if (flight.stall > 0.3 && Math.floor(elapsed * 2.4) !== Math.floor((elapsed - delta) * 2.4)) playStallAlarm(flight.stall);

  updateTurbineAndWindAudio(flight.throttle, flight.speed, flight.stall);
}

export function gameLoop(now = performance.now()) {
  const delta = Math.min(0.06, (now - lastFrame) / 1000);
  lastFrame = now;
  if (state === 'flying' || state === 'result') {
    elapsed += delta;
    if (state === 'flying') simulate(delta);
    else {
      animateControlSurfaces(jet, { aileron: 0, elevator: 0, rudder: 0, burn: 0 });
      jet.position.copy(flight.position);
      jet.quaternion.setFromEuler(new THREE.Euler(flight.pitch, flight.yaw, flight.roll, 'YXZ'));
    }
    updateCamera(delta);
    updateDebris(delta);
    scene.userData.oceanMaterial.uniforms.uTime.value = elapsed;
    for (const strobe of scene.userData.airbaseBlink) strobe.visible = (elapsed * 1.1) % 1 < 0.42;
    scene.userData.clouds.children.forEach((cloud) => {
      cloud.position.x += cloud.userData.drift * delta;
      if (cloud.position.x > 5200) cloud.position.x = -4600;
    });
    hud.context.clearRect(0, 0, hud.size.width, hud.size.height);
    renderAvionicsHud(hud, hudData());
    if (result) drawResult();
    if (flash > 0.001) {
      hud.context.fillStyle = `rgba(255, 224, 170, ${flash * 0.55})`;
      hud.context.fillRect(0, 0, hud.size.width, hud.size.height);
      flash *= 1 - Math.min(1, delta * 3.4);
    }
  }
  renderer.render(scene, camera);
  requestAnimationFrame(gameLoop);
}

function drawResult() {
  const { context, size } = hud;
  context.fillStyle = 'rgba(4, 10, 16, 0.8)';
  context.fillRect(size.width / 2 - 210, size.height / 2 - 110, 420, 210);
  context.strokeStyle = '#7ff0ff';
  context.strokeRect(size.width / 2 - 210, size.height / 2 - 110, 420, 210);
  context.textAlign = 'center';
  context.fillStyle = '#ffc25c';
  context.font = '800 15px "DejaVu Sans", sans-serif';
  context.fillText(`${mission?.name ?? 'SORTIE'} — ${result.why.toUpperCase()}`, size.width / 2, size.height / 2 - 74);
  context.fillStyle = '#7ff0ff';
  context.font = '900 64px "DejaVu Sans", sans-serif';
  context.fillText(result.letter, size.width / 2 - 120, size.height / 2 + 12);
  context.font = '700 13px "DejaVu Sans", sans-serif';
  context.textAlign = 'left';
  result.lines.forEach((line, index) => context.fillText(line, size.width / 2 - 40, size.height / 2 - 16 + index * 22));
  context.fillStyle = '#ffc25c';
  context.font = '800 13px "DejaVu Sans", sans-serif';
  context.fillText(`score ${result.score}`, size.width / 2 - 40, size.height / 2 + 62);
  context.textAlign = 'center';
  context.fillStyle = '#9fd0e8';
  context.font = '600 12px "DejaVu Sans", sans-serif';
  context.fillText('R to fly it again · 1 2 3 pick another sortie', size.width / 2, size.height / 2 + 86);
}

/** The four pinned screenshots: fixed pose, fixed camera, fixed light, HUD read from the state. */
function applyShotScene(shot) {
  state = 'shot';
  boot.classList.add('hidden');
  const pose = (x, z, altitude, heading, pitch, roll, speed, gear, flaps, preset, cameraMode) => {
    flight.position.set(x, sampleHeight(scene, x, z) + altitude, z);
    flight.yaw = THREE.MathUtils.degToRad(-heading);
    flight.pitch = pitch;
    flight.roll = roll;
    flight.speed = speed;
    flight.throttle = 1.08;
    flight.gear = gear;
    flight.flaps = flaps;
    flight.onGround = false;
    flight.velocity.set(0, 0, -speed).applyEuler(new THREE.Euler(pitch, flight.yaw, roll, 'YXZ'));
    view = cameraMode;
    setLightingPreset(scene, preset);
    jet.position.copy(flight.position);
    jet.quaternion.setFromEuler(new THREE.Euler(pitch, flight.yaw, flight.roll, 'YXZ'));
    updateCamera(1);
  };

  const ring = mission.rings;
  if (shot === 1) {
    pose(AIRBASE.x - 260, AIRBASE.z + 2500, 210, 9, -0.05, 0.02, 128, 0.9, 0.5, 'sunset', 'chase');
    flight.fuel = 74;
    flight.hull = 96;
  } else if (shot === 2) {
    mission.captured = 3;
    pose(ring[3].x + 4, ring[3].z + 260, ring[3].y - sampleHeight(scene, ring[3].x, ring[3].z + 260), 0, 0.02, -0.12, 138, 0, 0.35, 'sunset', 'cockpit');
    flight.fuel = 51;
  } else if (shot === 3) {
    mission.captured = 4;
    pose(ring[4].x - 30, ring[4].z + 90, 96, 24, 0.06, 0.62, 152, 0, 0.3, 'sunset', 'chase');
    flight.fuel = 47;
  } else {
    pose(AIRBASE.x, AIRBASE.z + 470, 34, 2, -0.11, 0.02, 74, 1, 1, 'storm', 'chase');
    flight.fuel = 22;
    flight.hull = 88;
  }
  updateTargetRings(mission, 0.6, flight.position);
  jet.visible = shot !== 2;
  setLandingGearDeployment(jet, shot === 4 ? 1 : 0);
  animateControlSurfaces(jet, { aileron: Math.sign(flight.roll) * 0.4, elevator: 0, rudder: 0, burn: 0.7 });
  hud.context.clearRect(0, 0, hud.size.width, hud.size.height);
  renderAvionicsHud(hud, hudData());
  renderer.render(scene, camera);
  window.__shotReady = true;
}

export function initGame() {
  window.__dbg = () => ({
    state, view, speed: Math.round(flight.speed), altitude: Math.round(flight.position.y),
    hull: Math.round(flight.hull), fuel: Math.round(flight.fuel), aoa: Math.round(flight.aoa),
    stall: +flight.stall.toFixed(2), gates: mission?.captured ?? 0, finished: mission?.finished ?? false,
    crashed: flight.crashed, landed: flight.landed, gear: +flight.gear.toFixed(2), result: result?.letter ?? null,
  });
  window.__teleport = (x, y, z) => flight.position.set(x, y, z);
  sizeRenderer();
  buildLighting(scene, renderer);
  generateArchipelagoHeightmap(scene);
  createOceanAndSkyShader(scene);
  buildIlluminatedRunway(scene);
  spawnVolumetricClouds(scene);
  setLightingPreset(scene, 'sunset');

  jet = buildOriginalTwinJet();
  scene.add(jet);
  setLandingGearDeployment(jet, 0);

  sorties = getAvailableSorties();
  populateSortieBoard();
  bindFlightControls();
  window.addEventListener('resize', sizeRenderer);

  if (shotQuery >= 1 && shotQuery <= 4) {
    const wanted = shotQuery === 1 || shotQuery === 4 ? 2 : 1;
    mission = loadSortieMission(scene, sorties.find((entry) => entry.id === wanted), placeJetOnLine);
    applyShotScene(shotQuery);
  } else {
    mission = loadSortieMission(scene, sorties[0], placeJetOnLine);
    jet.position.copy(flight.position);
  }
  requestAnimationFrame(gameLoop);
}

initGame();
