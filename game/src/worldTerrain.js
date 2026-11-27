// The Aurelia Archipelago: a seeded heightfield of green terraces, bare rock and a carved river
// canyon, its ocean, its sky dome and the island airbase the sorties launch from. Every shape is
// generated from ARCHIPELAGO_SEED, so the same world comes up on every load and every frame of a
// screenshot scene is the same frame.
const THREE = window.THREE;

export const ARCHIPELAGO_SEED = 7319;
export const SEA_LEVEL = 0;
export const WORLD_SPAN = 9000;
export const AIRBASE = { x: 450, z: -1100, heading: 180, length: 1500, width: 44, elevation: 26 };

const GRID = 150;
const CELL = WORLD_SPAN / GRID;

/** The runway strip is flattened into the island so the approach glide slope is legal all the way in. */
const RUNWAY_HALF_W = 34;
const RUNWAY_HALF_L = AIRBASE.length / 2 + 90;

const ISLANDS = [
  { x: 350, z: -950, radius: 1900, height: 300, ridges: 3 },
  { x: -2350, z: -1500, radius: 1250, height: 250, ridges: 2 },
  { x: 2950, z: 900, radius: 1500, height: 290, ridges: 3 },
  { x: -1400, z: 2200, radius: 1050, height: 180, ridges: 2 },
  { x: 3400, z: -2600, radius: 900, height: 150, ridges: 1 },
];

const CLOUD_PUFFS = 150;

/** Integer hash of a lattice cell: the only randomness the world has. */
function hash2(ix, iz, salt) {
  let h = ix * 374761393 + iz * 668265263 + salt * 2246822519 + ARCHIPELAGO_SEED;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function smootherstep(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Value noise on the integer lattice, bilinear and smoothstepped. */
function valueNoise(x, z, salt) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smootherstep(x - ix);
  const fz = smootherstep(z - iz);
  const a = hash2(ix, iz, salt);
  const b = hash2(ix + 1, iz, salt);
  const c = hash2(ix, iz + 1, salt);
  const d = hash2(ix + 1, iz + 1, salt);
  return (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz;
}

/** Terraced fbm: the stairs give the green slopes their stepped, cultivated look. */
function teracedFbm(x, z, octaves) {
  let sum = 0;
  let amplitude = 1;
  let frequency = 1 / 900;
  let total = 0;
  for (let octave = 0; octave < octaves; octave += 1) {
    const raw = valueNoise(x * frequency, z * frequency, 11 + octave * 37);
    sum += Math.abs(raw * 2 - 1) * amplitude;
    total += amplitude;
    amplitude *= 0.5;
    frequency *= 2.07;
  }
  const normalised = sum / total;
  return Math.floor(normalised * 5) / 5 * 0.55 + normalised * 0.45;
}

/** Down the canyon floor, from the headwater to the sea, x follows this spline. */
export function canyonCenter(z) {
  return 1250 + 250 * Math.sin((1270 - z) / 470) + 90 * Math.sin((1270 - z) / 130);
}

/**
 * Island mass before the runway and the canyon are cut into it. Above SEA_LEVEL it is land, below it
 * the sea floor shelves away from the shelf line so the coast has a beach, not a cliff.
 */
function rawIslandHeight(x, z) {
  let mass = 0;
  for (const island of ISLANDS) {
    const dx = x - island.x;
    const dz = z - island.z;
    const distance = Math.sqrt(dx * dx + dz * dz) / island.radius;
    if (distance > 1) continue;
    const falloff = Math.pow(1 - distance, 1.8);
    const ridge = 0.55 + 0.45 * Math.sin(Math.atan2(dz, dx) * island.ridges * 2.4);
    mass = Math.max(mass, falloff * island.height * ridge);
  }
  if (mass === 0) return -34 - 12 * valueNoise(x / 600, z / 600, 3);
  const relief = 1 - teracedFbm(x, z, 6) * 0.9;
  return mass * Math.max(0.1, relief) + 7 * valueNoise(x / 90, z / 90, 21) - 8 * valueNoise(x / 260, z / 260, 31) - 8;
}

/** The island height with the runway plateau and the river canyon cut in. */
export function getHeight(x, z) {
  let height = rawIslandHeight(x, z);

  // River: a flat canyon bed with walls rising over 320 units either side.
  if (z > -260 && z < 1250) {
    const d = Math.abs(x - canyonCenter(z)) - 40;
    if (d < 320) {
      const wall = Math.max(0, 1 - Math.max(0, d) / 320);
      const bed = -9 + 3 * Math.sin(z / 90);
      height = bed + (height - bed) * wall * wall;
    }
  }

  // Cleared approach: the ground ramps down to the threshold over 2.1 km of the final, so a
  // straight 3-4 degree glide slope never crosses a hill on the way in.
  const corridorX = Math.abs(x - AIRBASE.x);
  const corridorZ = z - AIRBASE.z - RUNWAY_HALF_L;
  if (corridorX < 260 && corridorZ > 0 && corridorZ < 2100) {
    const ramp = AIRBASE.elevation + corridorZ * 0.062;
    const corridor = 1 - Math.max(0, corridorX - 110) / 150;
    const along = Math.min(1, corridorZ / 320);
    height += (ramp - height) * corridor * smootherstep(along);
  }

  // Runway plateau, blended over 90 units so the mesh has no step at its edge.
  const rx = Math.abs(x - AIRBASE.x);
  const rz = Math.abs(z - AIRBASE.z);
  const blend = Math.max(
    Math.max(0, rx - RUNWAY_HALF_W) / 90,
    Math.max(0, rz - RUNWAY_HALF_L) / 90,
  );
  if (blend < 1) height = AIRBASE.elevation + (height - AIRBASE.elevation) * smootherstep(blend);

  return height;
}

/** Bilinear sample of the baked grid: what physics, the gear and the camera collide against. */
export function sampleHeight(scene, x, z) {
  const grid = scene.userData.heightGrid;
  const gx = Math.min(GRID, Math.max(0, (x + WORLD_SPAN / 2) / CELL));
  const gz = Math.min(GRID, Math.max(0, (z + WORLD_SPAN / 2) / CELL));
  const x0 = Math.floor(gx);
  const z0 = Math.floor(gz);
  const fx = gx - x0;
  const fz = gz - z0;
  const at = (cx, cz) => grid[Math.min(GRID, cz) * (GRID + 1) + Math.min(GRID, cx)];
  return (
    at(x0, z0) * (1 - fx) * (1 - fz) + at(x0 + 1, z0) * fx * (1 - fz) +
    at(x0, z0 + 1) * (1 - fx) * fz + at(x0 + 1, z0 + 1) * fx * fz
  );
}

/** Terrain colour from height, slope and depth: sand, terrace green, rock and blue-grey scree. */
function paintVertex(color, height, slope) {
  if (height < 1.5) color.setHSL(0.11, 0.36, 0.62 + height * 0.01);
  else if (height < 9) color.setHSL(0.13, 0.3, 0.58);
  else if (height < 120) color.setHSL(0.28, 0.34, 0.31 + (120 - height) / 900);
  else if (height < 210) color.setHSL(0.33, 0.22 + slope * 0.3, 0.3 - slope * 0.1);
  else color.setHSL(0.09, 0.1, 0.55 + (height - 210) / 1400);
}

export function generateArchipelagoHeightmap(scene) {
  const geometry = new THREE.PlaneGeometry(WORLD_SPAN, WORLD_SPAN, GRID, GRID);
  geometry.rotateX(-Math.PI / 2);

  const grid = new Float32Array((GRID + 1) * (GRID + 1));
  const position = geometry.attributes.position;
  const color = new THREE.Color();
  const colors = new Float32Array(position.count * 3);

  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const z = position.getZ(index);
    const height = getHeight(x, z);
    position.setY(index, height);
    grid[index] = height;
  }
  geometry.computeVertexNormals();

  const normal = geometry.attributes.normal;
  for (let index = 0; index < position.count; index += 1) {
    paintVertex(color, grid[index], 1 - Math.abs(normal.getY(index)));
    color.toArray(colors, index * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0.02, flatShading: true }),
  );
  mesh.name = 'archipelago';
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  scene.add(mesh);
  scene.userData.heightGrid = grid;
  return mesh;
}

const OCEAN_VERT = `
  varying vec3 vWorld;
  varying float vWave;
  uniform float uTime;
  void main() {
    vec3 p = position;
    float w = sin(p.x * 0.011 + uTime * 0.7) * 1.6 + sin(p.y * 0.017 - uTime * 0.9) * 1.1;
    w += sin((p.x + p.y) * 0.004 + uTime * 0.35) * 2.2;
    p.z += w;
    vWave = w;
    vec4 world = modelMatrix * vec4(p, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const OCEAN_FRAG = `
  varying vec3 vWorld;
  varying float vWave;
  uniform vec3 uSky;
  uniform vec3 uDeep;
  uniform vec3 uSun;
  uniform vec3 uSunColor;
  void main() {
    vec3 viewDir = normalize(cameraPosition - vWorld);
    float fresnel = pow(1.0 - max(viewDir.y, 0.0), 3.0);
    vec3 base = mix(uDeep, uSky, fresnel * 0.85);
    vec3 half = normalize(normalize(uSun) + viewDir);
    float spec = pow(max(half.y, 0.0), 220.0) * 1.6 + pow(max(half.y, 0.0), 18.0) * 0.18;
    base += uSunColor * spec * (0.7 + vWave * 0.12);
    base += uSky * smoothstep(2.0, 0.0, abs(vWave)) * 0.06;
    gl_FragColor = vec4(base, 1.0);
  }
`;

export function createOceanAndSkyShader(scene) {
  const skyUniforms = {
    uZenith: { value: new THREE.Color('#1d5fa8') },
    uHorizon: { value: new THREE.Color('#cfe4f2') },
    uSunDir: { value: new THREE.Vector3(0.4, 0.5, 0.4).normalize() },
    uSunColor: { value: new THREE.Color('#ffe6bd') },
  };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(WORLD_SPAN * 0.62, 32, 18),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: skyUniforms,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `
        varying vec3 vDir;
        uniform vec3 uZenith, uHorizon, uSunColor;
        uniform vec3 uSunDir;
        void main() {
          float h = clamp(vDir.y, -1.0, 1.0);
          vec3 sky = mix(uHorizon, uZenith, pow(max(h, 0.0), 0.55));
          sky = mix(sky, uHorizon * 0.7, smoothstep(0.0, -0.25, h));
          float glow = pow(max(dot(normalize(vDir), normalize(uSunDir)), 0.0), 6.0);
          sky += uSunColor * glow * 0.55;
          float disc = smoothstep(0.9994, 0.99985, dot(normalize(vDir), normalize(uSunDir)));
          sky += uSunColor * disc * 2.4;
          gl_FragColor = vec4(sky, 1.0);
        }`,
    }),
  );
  sky.name = 'sky';
  scene.add(sky);

  const oceanMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSky: { value: new THREE.Color('#9dc6e4') },
      uDeep: { value: new THREE.Color('#0a3a5c') },
      uSun: { value: skyUniforms.uSunDir.value },
      uSunColor: { value: new THREE.Color('#ffe8c4') },
    },
    vertexShader: OCEAN_VERT,
    fragmentShader: OCEAN_FRAG,
  });
  const ocean = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_SPAN * 1.6, WORLD_SPAN * 1.6, 180, 180), oceanMaterial);
  ocean.rotation.x = -Math.PI / 2;
  ocean.position.y = SEA_LEVEL;
  ocean.name = 'ocean';
  ocean.userData.isWater = true;
  scene.add(ocean);

  scene.userData.sky = sky;
  scene.userData.skyUniforms = skyUniforms;
  scene.userData.ocean = ocean;
  scene.userData.oceanMaterial = oceanMaterial;
  return { sky, ocean };
}

/** Runway, centreline, lead-in lights, PAPI glide slope, apron and the tower that marks the field. */
export function buildIlluminatedRunway(scene) {
  const base = new THREE.Group();
  base.name = 'airbase';
  base.position.set(AIRBASE.x, AIRBASE.elevation, AIRBASE.z);
  scene.add(base);

  const asphalt = new THREE.Mesh(
    new THREE.BoxGeometry(AIRBASE.width, 1.2, AIRBASE.length),
    new THREE.MeshStandardMaterial({ color: '#2b2f34', roughness: 0.88 }),
  );
  asphalt.position.y = 0.4;
  asphalt.receiveShadow = true;
  base.add(asphalt);

  const shoulder = new THREE.Mesh(
    new THREE.BoxGeometry(AIRBASE.width + 26, 0.7, AIRBASE.length + 30),
    new THREE.MeshStandardMaterial({ color: '#4c5342', roughness: 0.95 }),
  );
  shoulder.position.y = 0.15;
  base.add(shoulder);

  const paint = new THREE.MeshBasicMaterial({ color: '#f2f5f2' });
  const centre = new THREE.Mesh(new THREE.PlaneGeometry(1.6, AIRBASE.length - 40), paint);
  centre.rotation.x = -Math.PI / 2;
  centre.position.y = 1.02;
  base.add(centre);

  for (const side of [-1, 1]) {
    const edge = new THREE.Mesh(new THREE.PlaneGeometry(0.9, AIRBASE.length - 30), paint);
    edge.rotation.x = -Math.PI / 2;
    edge.position.set(side * (AIRBASE.width / 2 - 3), 1.02, 0);
    base.add(edge);
  }

  for (let step = 0; step < 9; step += 1) {
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(AIRBASE.width - 14, 6), paint);
    bar.rotation.x = -Math.PI / 2;
    bar.position.set(0, 1.02, -AIRBASE.length / 2 + 70 + step * 22);
    base.add(bar);
  }

  // Threshold bars and the numbers, laid at both ends so either approach reads as a runway.
  for (const end of [-1, 1]) {
    for (let bar = 0; bar < 8; bar += 1) {
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 26), paint);
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(-14 + bar * 4, 1.03, end * (AIRBASE.length / 2 - 26));
      base.add(stripe);
    }
  }

  // Edge lights: amber on the sides, pulsing green approach strobes on the centreline lead-in.
  const edgeGeo = new THREE.SphereGeometry(0.8, 8, 6);
  const amber = new THREE.MeshBasicMaterial({ color: '#ffb43c' });
  const green = new THREE.MeshBasicMaterial({ color: '#5dffa8' });
  const blink = [];
  for (let step = -AIRBASE.length / 2; step <= AIRBASE.length / 2; step += 30) {
    for (const side of [-1, 1]) {
      const light = new THREE.Mesh(edgeGeo, amber);
      light.position.set(side * (AIRBASE.width / 2 + 3), 1.6, step);
      base.add(light);
    }
  }
  for (let step = 1; step <= 12; step += 1) {
    const strobe = new THREE.Mesh(edgeGeo, green);
    strobe.position.set(0, 2, AIRBASE.length / 2 + step * 34);
    strobe.scale.setScalar(1.4);
    base.add(strobe);
    blink.push(strobe);
  }

  // PAPI: four boxes on the left of the approach, red below the slope and white on it.
  const papi = new THREE.Group();
  for (let lamp = 0; lamp < 4; lamp += 1) {
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 1.8, 1.2),
      new THREE.MeshBasicMaterial({ color: lamp < 2 ? '#ff3f36' : '#fdfdff' }),
    );
    box.position.set(-AIRBASE.width / 2 - 12, 1.4, AIRBASE.length / 2 + 20 - lamp * 8);
    papi.add(box);
  }
  base.add(papi);

  const tower = new THREE.Mesh(
    new THREE.CylinderGeometry(5, 7, 34, 10),
    new THREE.MeshStandardMaterial({ color: '#cfd6d8', roughness: 0.7 }),
  );
  tower.position.set(-AIRBASE.width / 2 - 58, 17, -AIRBASE.length / 2 + 90);
  tower.castShadow = true;
  base.add(tower);
  const cab = new THREE.Mesh(
    new THREE.CylinderGeometry(9, 7.5, 9, 10),
    new THREE.MeshStandardMaterial({ color: '#16212b', emissive: '#3d7fa8', emissiveIntensity: 0.6, roughness: 0.4 }),
  );
  cab.position.set(tower.position.x, 37, tower.position.z);
  base.add(cab);

  // Hangars and the apron, so the island reads as an airbase and not a painted strip.
  for (let index = 0; index < 3; index += 1) {
    const hangar = new THREE.Mesh(
      new THREE.CylinderGeometry(26, 26, 46, 12, 1, false, 0, Math.PI),
      new THREE.MeshStandardMaterial({ color: '#84907c', roughness: 0.85, flatShading: true }),
    );
    hangar.rotation.set(Math.PI / 2, 0, Math.PI / 2);
    hangar.position.set(AIRBASE.width / 2 + 70 + index * 60, 0, -AIRBASE.length / 2 + 180);
    hangar.castShadow = true;
    base.add(hangar);
  }
  const apron = new THREE.Mesh(
    new THREE.BoxGeometry(210, 1, 260),
    new THREE.MeshStandardMaterial({ color: '#3b4045', roughness: 0.9 }),
  );
  apron.position.set(AIRBASE.width / 2 + 110, 0.5, -AIRBASE.length / 2 + 180);
  base.add(apron);

  scene.userData.airbase = base;
  scene.userData.airbaseBlink = blink;
  return base;
}

/** Two drifting cloud layers of soft sprites: high cirrus and fat cumulus below the cruise height. */
export function spawnVolumetricClouds(scene) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  const puff = context.createRadialGradient(64, 64, 4, 64, 64, 62);
  puff.addColorStop(0, 'rgba(255,255,255,0.95)');
  puff.addColorStop(0.5, 'rgba(240,246,252,0.42)');
  puff.addColorStop(1, 'rgba(226,238,248,0)');
  context.fillStyle = puff;
  context.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);

  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, opacity: 0.85, depthWrite: false });
  const layer = new THREE.Group();
  layer.name = 'clouds';
  for (let index = 0; index < CLOUD_PUFFS; index += 1) {
    const sprite = new THREE.Sprite(material);
    const angle = hash2(index, 3, 5) * Math.PI * 2;
    const radius = 500 + hash2(index, 7, 9) * WORLD_SPAN * 0.5;
    const high = index % 3 === 0;
    sprite.position.set(
      Math.cos(angle) * radius + 400,
      high ? 1150 + hash2(index, 11, 2) * 500 : 210 + hash2(index, 13, 4) * 240,
      Math.sin(angle) * radius - 600,
    );
    sprite.scale.setScalar(high ? 900 + hash2(index, 17, 6) * 700 : 380 + hash2(index, 19, 8) * 520);
    sprite.userData.drift = 4 + hash2(index, 23, 1) * 9;
    layer.add(sprite);
  }
  scene.add(layer);
  scene.userData.clouds = layer;
  return layer;
}

const PRESETS = {
  sunset: {
    sun: new THREE.Vector3(-0.75, 0.19, 0.62).normalize(),
    zenith: '#3f6fae', horizon: '#ffc47a', sunColor: '#ffd7a0',
    light: '#ffc480', lightI: 1.5, fill: 1.1, ambient: '#7d6a86', ambientI: 0.55, fog: '#e8b183', fogI: 0.9,
    oceanSky: '#c19d86', oceanDeep: '#1d3f56', exposure: 1.06,
  },
  noon: {
    sun: new THREE.Vector3(0.32, 0.86, 0.4).normalize(),
    zenith: '#1a63b8', horizon: '#d5eaf7', sunColor: '#fff8e6',
    light: '#fff6e2', lightI: 2.1, fill: 0.5, ambient: '#9dc0dd', ambientI: 0.72, fog: '#cfe3f0', fogI: 1.5,
    oceanSky: '#a8cee8', oceanDeep: '#0a3c60', exposure: 1.0,
  },
  storm: {
    sun: new THREE.Vector3(0.55, 0.34, -0.72).normalize(),
    zenith: '#2c3d52', horizon: '#8fa3b4', sunColor: '#cfd8e2',
    light: '#b9c7d4', lightI: 1.15, fill: 0.7, ambient: '#5d6e80', ambientI: 0.75, fog: '#7f92a2', fogI: 1.2,
    oceanSky: '#6f889b', oceanDeep: '#16303f', exposure: 0.94,
  },
};

export const PRESET_NAMES = Object.keys(PRESETS);

/** Lighting is a switch, not a slider: one coherent grade per preset, sky and fog included. */
export function setLightingPreset(scene, name) {
  const preset = PRESETS[name] ?? PRESETS.sunset;
  const { skyUniforms, oceanMaterial } = scene.userData;
  skyUniforms.uSunDir.value.copy(preset.sun);
  skyUniforms.uZenith.value.set(preset.zenith);
  skyUniforms.uHorizon.value.set(preset.horizon);
  skyUniforms.uSunColor.value.set(preset.sunColor);
  oceanMaterial.uniforms.uSun.value.copy(preset.sun);
  oceanMaterial.uniforms.uSky.value.set(preset.oceanSky);
  oceanMaterial.uniforms.uDeep.value.set(preset.oceanDeep);
  oceanMaterial.uniforms.uSunColor.value.set(preset.sunColor);

  const light = scene.userData.sunLight;
  light.color.set(preset.light);
  light.intensity = preset.lightI;
  light.position.copy(preset.sun).multiplyScalar(4000);
  scene.userData.fill.intensity = preset.fill;
  scene.userData.ambient.color.set(preset.ambient);
  scene.userData.ambient.intensity = preset.ambientI;
  scene.userData.hemi.color.set(preset.horizon);
  scene.userData.hemi.groundColor.set(preset.oceanDeep);

  if (!scene.fog) scene.fog = new THREE.Fog(preset.fog, 1800, WORLD_SPAN * 0.82);
  scene.fog.color.set(preset.fog);
  scene.fog.near = 1800 / preset.fogI;
  scene.fog.far = WORLD_SPAN * 0.82 * preset.fogI;
  scene.userData.renderer.toneMappingExposure = preset.exposure;
  scene.userData.preset = name;
}

export function buildLighting(scene, renderer) {
  const sun = new THREE.DirectionalLight('#ffd9a8', 1.5);
  sun.position.set(-3000, 800, 2500);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 50;
  sun.shadow.camera.far = 9000;
  sun.shadow.camera.left = -1600;
  sun.shadow.camera.right = 1600;
  sun.shadow.camera.top = 1600;
  sun.shadow.camera.bottom = -1600;
  sun.shadow.bias = -0.0006;
  scene.add(sun);
  scene.add(sun.target);

  const ambient = new THREE.AmbientLight('#7d6a86', 0.5);
  const hemi = new THREE.HemisphereLight('#cfe4f2', '#0a3a5c', 0.55);
  scene.add(ambient, hemi);

  // A fill from behind the chase camera keeps the jet readable when it is flying into the sun.
  const fill = new THREE.DirectionalLight('#cfe4ff', 0.8);
  fill.position.set(2200, 1400, -2600);
  scene.add(fill);

  scene.userData.sunLight = sun;
  scene.userData.fill = fill;
  scene.userData.ambient = ambient;
  scene.userData.hemi = hemi;
  scene.userData.renderer = renderer;
}
