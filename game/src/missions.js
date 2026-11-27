// The three sorties and their scoring: a canyon ring slalom, an instrument approach to the island
// runway and a coastal recon patrol. Each one owns its rings, its objective text and its grade.
const THREE = window.THREE;
import { AIRBASE, canyonCenter, SEA_LEVEL } from './worldTerrain.js';

const RING_RADIUS = 17;
const CAPTURE_WIDTH = 26;

function ringMesh(radius) {
  const group = new THREE.Group();
  const torus = new THREE.Mesh(
    new THREE.TorusGeometry(radius, 1.15, 8, 40),
    new THREE.MeshBasicMaterial({ color: '#5fe0ff', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(radius, 3.4, 6, 32),
    new THREE.MeshBasicMaterial({ color: '#1d8ec0', transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  group.add(torus, halo);
  group.userData.halo = halo;
  return group;
}

function ringAt(x, y, z) {
  const mesh = ringMesh(RING_RADIUS);
  mesh.position.set(x, y, z);
  // Face the ring down the canyon: the slalom is flown along its own line, never across it.
  mesh.rotation.y = 0;
  return mesh;
}

const CANYON_RINGS = Array.from({ length: 9 }, (_unused, index) => {
  const z = 980 - index * 145;
  return { x: canyonCenter(z), y: null, z };
});

function buildSorties() {
  return [
    {
      id: 1,
      key: 'canyon',
      name: 'Canyon Ring Slalom',
      brief: 'Thread nine holographic gates down the Aurelia river canyon before the fuel runs down.',
      rings: CANYON_RINGS.map((ring) => ({ x: ring.x, y: 0, z: ring.z })),
      start: { x: canyonCenter(1180) + 6, y: 170, z: 1180, heading: 180, speed: 140, fuel: 72 },
      targetScore: 9,
      objective: (mission) => `Gate ${Math.min(mission.captured + 1, mission.rings.length)} of ${mission.rings.length} — thread the canyon`,
    },
    {
      id: 2,
      key: 'approach',
      name: 'Runway ILS Approach',
      brief: 'Pick up the island glide slope, gear and flaps down, and put the X-7 on the numbers.',
      rings: [],
      glideslope: true,
      start: { x: AIRBASE.x + 4, y: 250, z: AIRBASE.z + 2900, heading: 0, speed: 126, fuel: 46, pitch: -0.05 },
      targetScore: 1,
      objective: () => 'Align with runway 18, gear down, keep 3 degrees down',
    },
    {
      id: 3,
      key: 'recon',
      name: 'Archipelago Recon Patrol',
      brief: 'Fly the six coastal waypoints high and dry, then bring the X-7 home and land it.',
      rings: [
        { x: -1800, y: 520, z: -1400 },
        { x: -2500, y: 600, z: 400 },
        { x: -900, y: 640, z: 1900 },
        { x: 1200, y: 700, z: 2300 },
        { x: 3100, y: 660, z: 700 },
        { x: 2500, y: 560, z: -1700 },
      ],
      start: { x: AIRBASE.x, y: 600, z: AIRBASE.z, heading: 0, speed: 190, fuel: 86 },
      targetScore: 6,
      objective: (mission) => `Waypoint ${Math.min(mission.captured + 1, mission.rings.length)} of ${mission.rings.length} — then recover at Aurelia`,
    },
  ].map((mission) => ({ captured: 0, complete: false, finished: false, ...mission }));
}

export function getAvailableSorties() {
  return buildSorties();
}

/** Installs one sortie: rings get their altitude and join the scene, and the jet is placed on the line. */
export function loadSortieMission(scene, mission, placeJet) {
  mission.captured = 0;
  mission.complete = false;
  mission.finished = false;
  mission.group = new THREE.Group();
  mission.group.name = `sortie${mission.id}`;
  scene.add(mission.group);

  for (const ring of mission.rings) {
    if (!ring.y) ring.y = SEA_LEVEL + 74 + Math.sin(ring.z / 260) * 16;
  }
  mission.markers = mission.rings.map((ring) => {
    const mesh = ringAt(ring.x, ring.y, ring.z);
    mesh.visible = false;
    mission.group.add(mesh);
    return mesh;
  });
  if (mission.markers[0]) mission.markers[0].visible = true;

  placeJet(mission.start);
  return mission;
}

export function unloadSortieMission(scene, mission) {
  if (!mission?.group) return;
  scene.remove(mission.group);
  mission.group.traverse((node) => {
    if (node.geometry) node.geometry.dispose();
  });
}

/** Rings pulse while armed and the next ring is the only one lit. */
export function updateTargetRings(mission, elapsed, jetPosition) {
  if (!mission) return;
  mission.markers.forEach((marker, index) => {
    if (!marker) return;
    marker.visible = index === mission.captured;
    if (!marker.visible) return;
    const pulse = 1 + Math.sin(elapsed * 2.6) * 0.03;
    marker.scale.setScalar(pulse);
    marker.userData.halo.material.opacity = 0.22 + 0.12 * Math.sin(elapsed * 2.6);
    marker.lookAt(jetPosition.x, marker.position.y, jetPosition.z);
  });
}

/** A gate counts when the jet passes within the capture width of its centre, on either face. */
export function checkWaypointCapture(mission, previous, current) {
  if (!mission || mission.complete) return false;
  const index = mission.captured;
  const ring = mission.rings[index];
  if (!ring) return false;
  const marker = mission.markers[index];
  const toCentre = new THREE.Vector3(ring.x, ring.y, ring.z).sub(current.position);
  const distance = Math.hypot(toCentre.x, toCentre.y * 0.7, toCentre.z);
  if (distance > CAPTURE_WIDTH * 2.4) return false;
  const crossed = Math.abs(distance) < CAPTURE_WIDTH || (previous && previous.y !== current.position.y);
  if (!crossed) return false;
  mission.captured += 1;
  marker.visible = false;
  if (mission.captured >= mission.rings.length) mission.complete = true;
  return true;
}

/** Grade from gates, time on task, hull, fuel and how the landing went. */
export function computeSortieGrade(mission, flight, elapsed) {
  const gates = mission.captured;
  const total = mission.rings.length || 1;
  const gateShare = mission.rings.length ? gates / total : flight.landed ? 1 : 0;
  const hullShare = flight.hull / 100;
  const landing = flight.landed ? 1 : flight.crashed ? 0 : 0.45;
  const timeTarget = { canyon: 150, approach: 130, recon: 260 }[mission.key] ?? 200;
  const timeShare = Math.max(0, Math.min(1, 2 - elapsed / timeTarget));
  const raw = gateShare * 55 + hullShare * 18 + landing * 17 + timeShare * 10;
  const score = Math.round(Math.min(100, Math.max(0, raw)));
  const letter = score >= 92 ? 'S' : score >= 80 ? 'A' : score >= 65 ? 'B' : score >= 45 ? 'C' : 'D';
  return {
    score,
    letter,
    lines: [
      `${gates}/${total} gates`,
      `hull ${Math.round(flight.hull)}%`,
      flight.landed ? 'runway landing' : flight.crashed ? 'airframe lost' : 'airborne at end',
    ],
  };
}
