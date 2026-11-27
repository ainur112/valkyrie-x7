// The Valkyrie X-7: an original twin-jet trials aircraft built from primitives, with swept wings,
// canted twin tails, a live canopy, surfaces that visibly answer the stick, retractable gear and
// afterburners. Nothing here is loaded: every panel is geometry.
const THREE = window.THREE;

const BODY = new THREE.MeshStandardMaterial({ color: '#98a3ad', roughness: 0.42, metalness: 0.62 });
const PANEL = new THREE.MeshStandardMaterial({ color: '#5d6873', roughness: 0.5, metalness: 0.55 });
const ACCENT = new THREE.MeshStandardMaterial({ color: '#ff8a3c', roughness: 0.38, metalness: 0.35 });
const DARK = new THREE.MeshStandardMaterial({ color: '#1d2329', roughness: 0.62, metalness: 0.45 });
const GLASS = new THREE.MeshPhysicalMaterial({
  color: '#9fd8ff', roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.34,
  emissive: '#2f7fb8', emissiveIntensity: 0.22, side: THREE.DoubleSide,
});
const BURN = new THREE.MeshBasicMaterial({
  color: '#7fc4ff', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false,
});

/** A thin lozenge wing panel: `sign` mirrors it to the other side of the fuselage. */
function wingPanel(sign, root, tip, thickness) {
  const shape = new THREE.Shape();
  shape.moveTo(sign * root.x, root.leading);
  shape.lineTo(sign * tip.x, tip.leading);
  shape.lineTo(sign * tip.x, tip.trailing);
  shape.lineTo(sign * root.x, root.trailing);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: true, bevelSize: 0.09, bevelThickness: 0.06, bevelSegments: 2 });
  geometry.rotateX(Math.PI / 2);
  geometry.translate(0, thickness / 2, 0);
  const mesh = new THREE.Mesh(geometry, BODY);
  mesh.castShadow = true;
  return mesh;
}

/** A control surface on a hinge: the visible answer to the stick. */
function controlSurface(width, chord, hinge, axis, sign) {
  const pivot = new THREE.Object3D();
  pivot.position.set(0, 0, hinge);
  const surface = new THREE.Mesh(new THREE.BoxGeometry(width, 0.16, chord), PANEL);
  surface.position.z = chord / 2;
  surface.castShadow = true;
  pivot.add(surface);
  pivot.userData.axis = axis;
  pivot.userData.sign = sign;
  return pivot;
}

function navLight(color, position) {
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.19, 8, 6),
    new THREE.MeshBasicMaterial({ color }),
  );
  bulb.position.copy(position);
  return bulb;
}

/** Two letters of livery on the fin, as a data-URI decal: still no network, and no font file. */
function liveryDecal() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  context.fillStyle = '#ff8a3c';
  context.fillRect(0, 96, 256, 10);
  context.fillStyle = '#f2f7fb';
  context.font = 'bold 78px "DejaVu Sans", sans-serif';
  context.fillText('X-7', 24, 84);
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: texture, roughness: 0.4, metalness: 0.4 });
}

/**
 * Builds the aircraft under an empty group. The group's children keep their own names
 * (aileronLeft, elevatorRight, rudderLeft, gearBay, afterburnerLeft, ...) and are animated by
 * animateControlSurfaces, setLandingGearDeployment and updateNavLightsAndExhaust.
 */
export function buildOriginalTwinJet() {
  const jet = new THREE.Group();
  jet.name = 'valkyrieX7';

  // Fuselage: a lathed shell, sharp at the nose, broad at the intake and tapering into the tail.
  const profile = [
    [0.06, -9.6], [0.3, -8.6], [0.62, -7.2], [0.95, -5.6], [1.22, -3.8],
    [1.38, -1.6], [1.36, 0.8], [1.2, 3.2], [0.98, 5.6], [0.72, 7.6], [0.5, 9.1],
  ].map(([radius, z]) => new THREE.Vector2(radius, z));
  const fuselage = new THREE.Mesh(new THREE.LatheGeometry(profile, 22), BODY);
  fuselage.rotation.x = Math.PI / 2;
  fuselage.castShadow = true;
  jet.add(fuselage);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.9, 8), DARK);
  nose.rotation.x = -Math.PI / 2;
  nose.position.z = -10;
  jet.add(nose);

  // Spine and belly strakes break up the silhouette so the jet reads as built, not extruded.
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.32, 6.4), PANEL);
  spine.position.set(0, 1.24, 0.4);
  jet.add(spine);
  for (const side of [-1, 1]) {
    const strake = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.22, 5.2), PANEL);
    strake.position.set(side * 0.95, -0.86, 1.4);
    jet.add(strake);
    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.86, 2.2), DARK);
    intake.position.set(side * 1.5, -0.42, -2.6);
    jet.add(intake);
  }

  // Wings: swept, with anhedral tips, and a hinge line for each aileron.
  const rootWing = { x: 1.15, leading: -3.4, trailing: 3.30 };
  const tipWing = { x: 6.30, leading: 1.15, trailing: 2.95 };
  for (const side of [-1, 1]) {
    const wing = wingPanel(side, rootWing, tipWing, 0.34);
    wing.position.y = -0.18;
    wing.rotation.z = side * 0.03;
    jet.add(wing);
    const tipFin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.9, 1.5), ACCENT);
    tipFin.position.set(side * 6.3, 0.24, 2.1);
    jet.add(tipFin);
    const aileron = controlSurface(3.9, 0.86, 2.9, 'x', side);
    aileron.position.set(side * 4.1, -0.16, 0);
    jet.add(aileron);
    aileron.name = side < 0 ? 'aileronLeft' : 'aileronRight';
  }

  // Canards ahead of the wing, the X-7's signature.
  for (const side of [-1, 1]) {
    const canard = wingPanel(side, { x: 0.8, leading: -6.1, trailing: -4.7 }, { x: 3.1, leading: -5.5, trailing: -4.35 }, 0.16);
    canard.position.y = 0.16;
    jet.add(canard);
    const flap = controlSurface(2.0, 0.5, -4.75, 'x', side * -1);
    flap.scale.z = -1;
    flap.position.set(side * 1.9, 0.16, 0);
    jet.add(flap);
    flap.name = side < 0 ? 'canardLeft' : 'canardRight';
  }

  // Twin vertical tails, canted outboard, with the livery decal and a rudder on each.
  for (const side of [-1, 1]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.4, 2.5), BODY);
    fin.position.set(side * 0.95, 1.9, 6.4);
    fin.rotation.z = side * -0.34;
    fin.castShadow = true;
    jet.add(fin);

    const decal = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.85), liveryDecal());
    decal.position.set(side * 1.10, 2.25, 6.35);
    decal.rotation.y = side * Math.PI / 2;
    decal.rotation.x = side * -0.34;
    jet.add(decal);

    const rudder = controlSurface(0.14, 1.1, 7.5, 'y', side);
    rudder.position.set(side * 1.09, 2.0, 0);
    rudder.rotation.z = side * -0.34;
    jet.add(rudder);
    rudder.name = side < 0 ? 'rudderLeft' : 'rudderRight';

    const strobe = navLight(side < 0 ? '#ff2f2f' : '#3dff7a', new THREE.Vector3(side * 6.35, 0.3, 1.5));
    strobe.name = side < 0 ? 'navRed' : 'navGreen';
    jet.add(strobe);
    const tailStrobe = navLight('#ffffff', new THREE.Vector3(side * 1.15, 3.4, 7.2));
    tailStrobe.material.transparent = true;
    tailStrobe.name = 'strobe';
    jet.add(tailStrobe);
  }

  // All-moving tailplanes, hinged at the rear.
  for (const side of [-1, 1]) {
    const tailplane = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.14, 1.5), PANEL);
    tailplane.position.set(side * 2.4, -0.1, 7.5);
    jet.add(tailplane);
    const elevator = controlSurface(2.4, 0.62, 8.2, 'x', side);
    elevator.position.set(side * 2.4, -0.1, 0);
    jet.add(elevator);
    elevator.name = side < 0 ? 'elevatorLeft' : 'elevatorRight';
  }

  // Cockpit: tub, seat, lit glass displays and the canopy over them.
  const tub = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 2.6), DARK);
  tub.position.set(0, 0.82, -4.4);
  jet.add(tub);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.9, 0.7), PANEL);
  seat.position.set(0, 1.18, -3.7);
  jet.add(seat);
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(1.05, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), GLASS);
  canopy.scale.set(1, 1.25, 2.1);
  canopy.position.set(0, 1.02, -4.3);
  jet.add(canopy);

  const mfdMaterial = new THREE.MeshBasicMaterial({ color: '#67e0ff' });
  for (const side of [-1, 1]) {
    const mfd = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.38), mfdMaterial);
    mfd.position.set(side * 0.36, 1.06, -4.75);
    mfd.rotation.x = -0.5;
    jet.add(mfd);
  }

  // Exhausts and afterburner cones.
  for (const side of [-1, 1]) {
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.5, 12, 1, true), DARK);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(side * 0.66, -0.18, 9.1);
    jet.add(nozzle);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.42, 2.6, 12, 1, true), BURN);
    cone.rotation.x = -Math.PI / 2;
    cone.position.set(side * 0.66, -0.18, 10.4);
    cone.name = side < 0 ? 'afterburnerLeft' : 'afterburnerRight';
    jet.add(cone);
    const glow = new THREE.PointLight('#7fc4ff', 12, 40, 2);
    glow.position.set(side * 0.66, -0.18, 10);
    glow.name = 'burnGlow';
    jet.add(glow);
  }

  // Retractable tricycle gear: over-centre struts, single nose wheel, twin main wheels.
  const gearBay = new THREE.Group();
  gearBay.name = 'gearBay';
  jet.add(gearBay);
  const legs = [
    { x: 0, z: -6.1, length: 1.5 },
    { x: -1.15, z: 0.6, length: 1.7 },
    { x: 1.15, z: 0.6, length: 1.7 },
  ];
  for (const leg of legs) {
    const pivot = new THREE.Object3D();
    pivot.position.set(leg.x, -0.85, leg.z);
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, leg.length, 6), DARK);
    strut.position.y = -leg.length / 2;
    pivot.add(strut);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, leg.x === 0 ? 0.3 : 0.42, 12), DARK);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.y = -leg.length;
    pivot.add(wheel);
    const door = new THREE.Mesh(new THREE.BoxGeometry(leg.x === 0 ? 0.5 : 0.9, 0.06, 1.0), PANEL);
    door.position.set(0, 0.04, 0.35);
    pivot.add(door);
    pivot.userData.leg = leg;
    gearBay.add(pivot);
  }
  gearBay.userData.deployment = 0;

  jet.userData.control = { aileron: 0, elevator: 0, rudder: 0, burn: 0 };
  return jet;
}

/** Writes the pilot's deflection onto the surfaces: ailerons and elevators opposite, rudders together. */
export function animateControlSurfaces(jet, control) {
  const clamp = (value) => Math.max(-1, Math.min(1, value));
  jet.userData.control = control;
  for (const child of jet.children) {
    const axis = child.userData.axis;
    if (!axis) continue;
    const name = child.name;
    let deflection = 0;
    if (name.startsWith('aileron')) deflection = control.aileron * (child.userData.sign < 0 ? 1 : -1) * 0.42;
    else if (name.startsWith('elevator')) deflection = control.elevator * 0.36;
    else if (name.startsWith('canard')) deflection = control.elevator * 0.28;
    else if (name.startsWith('rudder')) deflection = control.rudder * 0.5;
    if (axis === 'x') child.rotation.x = clamp(deflection);
    else child.rotation.y = clamp(deflection);
  }
}

/** deployment 0 is clean, 1 is down: the legs swing down and forward out of the bays. */
export function setLandingGearDeployment(jet, deployment) {
  const bay = jet.getObjectByName('gearBay');
  if (!bay) return;
  bay.userData.deployment = deployment;
  for (const pivot of bay.children) {
    const leg = pivot.userData.leg;
    const swing = (1 - deployment) * (Math.PI / 2);
    pivot.rotation.x = -swing * (leg.z < 0 ? 1 : -1);
    pivot.visible = deployment > 0.02;
  }
}

/** Strobes blink on a fixed 1.4 s cycle and the burner cones follow throttle and reheat. */
export function updateNavLightsAndExhaust(jet, control, elapsed) {
  const blink = (elapsed % 1.4) < 0.12;
  for (const child of jet.children) {
    if (child.name === 'strobe') child.visible = blink;
    if (child.name === 'burnGlow') child.intensity = 4 + control.burn * 26;
    if (child.name === 'afterburnerLeft' || child.name === 'afterburnerRight') {
      const scale = 0.35 + control.burn * 1.75;
      child.scale.set(0.85 + control.burn * 0.3, 0.85 + control.burn * 0.3, scale);
      child.position.z = 9.2 + scale * 1.25;
      child.material.color.setRGB(control.burn > 0.72 ? 1 : 0.5, control.burn > 0.72 ? 0.6 : 0.77, control.burn > 0.72 ? 0.28 : 1);
    }
  }
}
