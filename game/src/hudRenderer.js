// Avionics HUD: everything a pilot reads in one glance, drawn on a 2D overlay — the tapes, the
// ladder, the compass, the engine and damage bars, the coin-turning gun pipper, the radar and the
// sortie card. Numbers are the flight model's, never decorations.
const CYAN = '#7ff0ff';
const AMBER = '#ffc25c';
const RED = '#ff5c5c';
const GREEN = '#71ff9d';
const INK = 'rgba(6, 14, 22, 0.62)';

export function createHud(canvas) {
  const context = canvas.getContext('2d');
  const size = { width: canvas.width, height: canvas.height };

  function resize(width, height, ratio) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    size.width = width;
    size.height = height;
  }

  return { context, size, resize };
}

function panel(context, x, y, width, height) {
  context.fillStyle = INK;
  context.fillRect(x, y, width, height);
  context.strokeStyle = 'rgba(127, 240, 255, 0.34)';
  context.lineWidth = 1;
  context.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);
}

function label(context, text, x, y, color = CYAN, align = 'left') {
  context.font = '600 11px "DejaVu Sans", system-ui, sans-serif';
  context.fillStyle = color;
  context.textAlign = align;
  context.letterSpacing = '1.5px';
  context.fillText(text, x, y);
}

function bigValue(context, value, unit, x, y, color, align = 'left') {
  context.font = '800 40px "DejaVu Sans", system-ui, sans-serif';
  context.fillStyle = color;
  context.textAlign = align;
  context.fillText(value, x, y);
  const width = context.measureText(value).width;
  context.font = '700 13px "DejaVu Sans", system-ui, sans-serif';
  context.fillText(unit, align === 'right' ? x - width - 8 : x + width + 8, y);
}

function bar(context, x, y, height, fraction, color, caption, value) {
  context.fillStyle = 'rgba(6, 14, 22, 0.72)';
  context.fillRect(x, y, 13, height);
  const fill = Math.round(height * Math.max(0, Math.min(1, fraction)));
  context.fillStyle = color;
  context.fillRect(x, y + height - fill, 13, fill);
  context.strokeStyle = 'rgba(127, 240, 255, 0.45)';
  context.strokeRect(x + 0.5, y + 0.5, 12, height - 1);
  label(context, caption, x + 6.5, y - 6, CYAN, 'center');
  context.font = '800 12px "DejaVu Sans", sans-serif';
  context.fillStyle = color;
  context.textAlign = 'center';
  context.fillText(`${Math.round(value)}`, x + 6.5, y + height + 14);
}

/** Compass ribbon: 120 degrees of heading either side of the nose, boxed at the current heading. */
export function drawHeadingCompass(context, data, size) {
  const centre = size.width / 2;
  const top = 24;
  const width = 420;
  const span = 60;
  context.save();
  context.beginPath();
  context.rect(centre - width / 2, top, width, 46);
  context.clip();
  for (let degree = -span; degree <= span; degree += 5) {
    const x = centre + (degree / span) * (width / 2);
    const value = (Math.round(data.heading) + degree + 360) % 360;
    const major = value % 30 === 0;
    context.strokeStyle = major ? CYAN : 'rgba(127, 240, 255, 0.45)';
    context.lineWidth = major ? 1.6 : 1;
    context.beginPath();
    context.moveTo(x, top + 30);
    context.lineTo(x, top + (major ? 40 : 35));
    context.stroke();
    if (major) {
      context.font = '700 12px "DejaVu Sans", sans-serif';
      context.fillStyle = CYAN;
      context.textAlign = 'center';
      context.fillText(String(value).padStart(3, '0'), x, top + 24);
    }
  }
  context.restore();
  context.strokeStyle = AMBER;
  context.lineWidth = 2;
  context.strokeRect(centre - 21, top + 12, 42, 30);
  context.beginPath();
  context.moveTo(centre, top + 8);
  context.lineTo(centre - 6, top);
  context.lineTo(centre + 6, top);
  context.closePath();
  context.fillStyle = AMBER;
  context.fill();
}

/** Pitch ladder: bars every ten degrees, rolled with the wings, with the horizon through the centre. */
export function drawPitchLadder(context, data, size) {
  const centreX = size.width / 2;
  const centreY = size.height * 0.47;
  context.save();
  context.translate(centreX, centreY);
  context.rotate(-data.roll);
  const pixelsPerDegree = size.height / 42;
  for (let degree = -60; degree <= 60; degree += 5) {
    const offset = (data.pitch - degree) * pixelsPerDegree;
    if (Math.abs(offset) > size.height * 0.4) continue;
    const horizon = degree === 0;
    const half = horizon ? 300 : degree % 10 === 0 ? 118 : 64;
    context.strokeStyle = horizon ? CYAN : 'rgba(127, 240, 255, 0.62)';
    context.lineWidth = horizon ? 2 : 1.3;
    context.beginPath();
    context.moveTo(-half, offset);
    context.lineTo(-14, offset);
    context.moveTo(14, offset);
    context.lineTo(half, offset);
    if (!horizon) {
      const tick = degree > 0 ? 8 : -8;
      context.moveTo(-half, offset);
      context.lineTo(-half, offset + tick);
      context.moveTo(half, offset);
      context.lineTo(half, offset + tick);
    }
    context.stroke();
    if (degree % 10 === 0 && !horizon) {
      context.font = '700 11px "DejaVu Sans", sans-serif';
      context.fillStyle = CYAN;
      context.textAlign = 'left';
      context.fillText(String(Math.abs(degree)), half - 26, offset + 4);
    }
  }
  context.restore();

  // Bank scale and the fixed aircraft symbol.
  context.strokeStyle = CYAN;
  context.lineWidth = 2;
  context.beginPath();
  context.arc(centreX, centreY, 128, Math.PI * 1.2, Math.PI * 1.8);
  context.stroke();
  context.rotate(0);
  context.strokeStyle = AMBER;
  context.lineWidth = 3;
  context.beginPath();
  context.moveTo(centreX - 46, centreY);
  context.lineTo(centreX - 14, centreY);
  context.lineTo(centreX - 6, centreY + 8);
  context.moveTo(centreX + 46, centreY);
  context.lineTo(centreX + 14, centreY);
  context.lineTo(centreX + 6, centreY + 8);
  context.stroke();
  context.fillStyle = AMBER;
  context.fillRect(centreX - 2, centreY - 2, 4, 4);
}

/** The aircraft's own moving bank pointer on the arc. */
function drawBankPointer(context, data, size) {
  const centreX = size.width / 2;
  const centreY = size.height * 0.47;
  const angle = -Math.PI / 2 + data.roll;
  const x = centreX + Math.cos(angle) * 128;
  const y = centreY + Math.sin(angle) * 128;
  context.fillStyle = Math.abs(data.roll) > 0.6 ? AMBER : CYAN;
  context.beginPath();
  context.moveTo(x, y);
  context.lineTo(x - 5, y - 10);
  context.lineTo(x + 5, y - 10);
  context.closePath();
  context.fill();
}

/** Speed and altitude tapes, tied to the big readouts the criteria name. */
export function drawSpeedAndAltitudeTapes(context, data, size) {
  const left = 26;
  const right = size.width - 26;
  const midY = size.height * 0.46;

  panel(context, left, midY - 62, 132, 124);
  label(context, 'AIRSPEED', left + 10, midY - 44);
  bigValue(context, String(Math.round(data.speed)), 'KTS', left + 10, midY + 22, CYAN);

  panel(context, right - 132, midY - 62, 132, 124);
  label(context, 'ALTITUDE', right - 122, midY - 44);
  bigValue(context, String(Math.round(data.altitude / 10) * 10), 'FT', right - 10, midY + 22, CYAN, 'right');

  for (let tick = -4; tick <= 4; tick += 1) {
    const y = midY + 40 + tick * 9;
    context.strokeStyle = 'rgba(127, 240, 255, 0.5)';
    context.beginPath();
    context.moveTo(left + 12, y);
    context.lineTo(left + (tick % 2 ? 24 : 32), y);
    context.moveTo(right - 12, y);
    context.lineTo(right - (tick % 2 ? 24 : 32), y);
    context.stroke();
  }

  label(context, 'THROTTLE', left + 42, midY - 44, AMBER);
  context.font = '800 15px "DejaVu Sans", sans-serif';
  context.fillStyle = AMBER;
  context.textAlign = 'left';
  context.fillText(`${Math.round(Math.min(1, data.throttle) * 100)}%`, left + 42, midY - 24);
  if (data.throttle > 1.01) {
    label(context, 'REHEAT', left + 42, midY - 8, RED);
  }

  if (data.glide) {
    const good = Math.abs(data.glide.deviation) < 1.8;
    const tag = good ? GREEN : Math.abs(data.glide.deviation) < 4 ? AMBER : RED;
    panel(context, right - 156, midY + 70, 156, 44);
    label(context, 'GLIDE PATH 3.0°', right - 146, midY + 86, CYAN);
    context.font = '800 17px "DejaVu Sans", sans-serif';
    context.fillStyle = tag;
    context.textAlign = 'right';
    context.fillText(`${data.glide.angle.toFixed(1)}°`, right - 10, midY + 105);
    context.font = '700 11px "DejaVu Sans", sans-serif';
    context.textAlign = 'left';
    context.fillText(good ? 'ON SLOPE' : data.glide.deviation > 0 ? 'STEEP' : 'SHALLOW', right - 146, midY + 105);
  }

  bar(context, left + 40, size.height * 0.62, 90, data.fuel / 100, data.fuel < 22 ? RED : GREEN, 'FUEL', data.fuel);
  bar(context, left + 76, size.height * 0.62, 90, data.hull / 100, data.hull < 40 ? RED : CYAN, 'HULL', data.hull);
  bar(context, left + 112, size.height * 0.62, 90, Math.min(1, data.g / 9), data.g > 7 ? AMBER : CYAN, 'G', data.g);
}

/** Gear, flaps and brake state as three lamps. */
function drawConfigLamps(context, data, size) {
  const y = size.height - 96;
  const lamps = [
    { on: data.gear > 0.98, text: data.gear > 0.02 && data.gear < 0.98 ? 'GEAR MOV' : 'GEAR', color: data.gear > 0.02 ? GREEN : AMBER },
    { on: data.flaps > 0.98, text: `FLAPS ${Math.round(data.flaps * 100)}`, color: data.flaps > 0.02 ? GREEN : AMBER },
    { on: data.brakes > 0.05, text: 'BRAKE', color: data.brakes > 0.05 ? RED : AMBER },
  ];
  lamps.forEach((lamp, index) => {
    const x = 26 + index * 96;
    context.fillStyle = lamp.on ? lamp.color : 'rgba(6, 14, 22, 0.72)';
    context.fillRect(x, y, 88, 24);
    context.strokeStyle = lamp.color;
    context.strokeRect(x + 0.5, y + 0.5, 87, 23);
    context.font = '800 12px "DejaVu Sans", sans-serif';
    context.fillStyle = lamp.on ? '#04121a' : lamp.color;
    context.textAlign = 'center';
    context.fillText(lamp.text, x + 44, y + 16);
  });
}

/** The sortie card: what to do next, how far it is, and how the run is scoring. */
function drawMissionPanel(context, data, size) {
  const width = 460;
  const x = size.width / 2 - width / 2;
  const y = size.height - 98;
  panel(context, x, y, width, 72);
  label(context, `SORTIE ${data.sortie.id} · ${data.sortie.name.toUpperCase()}`, x + 12, y + 18, AMBER);
  context.font = '600 13px "DejaVu Sans", sans-serif';
  context.fillStyle = CYAN;
  context.textAlign = 'left';
  context.fillText(data.objective, x + 12, y + 38, width - 24);
  context.font = '800 12px "DejaVu Sans", sans-serif';
  context.fillStyle = AMBER;
  context.fillText(`GATES ${data.gates}/${data.gateTotal}`, x + 12, y + 58);
  context.textAlign = 'right';
  context.fillText(data.distance < 1000 ? `NEXT ${Math.round(data.distance)} M` : `NEXT ${(data.distance / 1852).toFixed(1)} NM`, x + width - 12, y + 58);
}

/** Tactical radar: a compass rose, the field, the next gate and the coastline under the jet. */
export function drawTacticalRadar(context, data, size) {
  const radius = 62;
  const cx = size.width - radius - 30;
  const cy = size.height - radius - 108;
  context.beginPath();
  context.arc(cx, cy, radius, 0, Math.PI * 2);
  context.fillStyle = 'rgba(4, 22, 26, 0.66)';
  context.fill();
  context.strokeStyle = 'rgba(127, 240, 255, 0.45)';
  context.lineWidth = 1.2;
  context.stroke();
  context.beginPath();
  context.arc(cx, cy, radius * 0.55, 0, Math.PI * 2);
  context.strokeStyle = 'rgba(127, 240, 255, 0.22)';
  context.stroke();
  context.beginPath();
  context.moveTo(cx - radius, cy);
  context.lineTo(cx + radius, cy);
  context.moveTo(cx, cy - radius);
  context.lineTo(cx, cy + radius);
  context.stroke();

  data.radar.slice(0, 40).forEach((blip) => {
    const distance = Math.min(radius - 4, (blip.distance / 6000) * radius);
    const angle = blip.bearing - data.heading - Math.PI / 2;
    context.fillStyle = blip.kind === 'gate' ? CYAN : blip.kind === 'field' ? GREEN : AMBER;
    context.beginPath();
    context.arc(cx + Math.cos(angle) * distance, cy + Math.sin(angle) * distance, blip.kind === 'gate' ? 3 : 2, 0, Math.PI * 2);
    context.fill();
  });

  context.fillStyle = AMBER;
  context.beginPath();
  context.moveTo(cx, cy - 6);
  context.lineTo(cx - 4, cy + 5);
  context.lineTo(cx + 4, cy + 5);
  context.closePath();
  context.fill();
  label(context, 'RADAR 6 KM', cx - radius + 4, cy + radius + 14, CYAN);
}

/** Target lead marker: a diamond on the next gate, with the range under it. */
function drawTargetMarker(context, data) {
  if (!data.target?.onScreen) {
    if (!data.target) return;
    const edgeX = Math.min(Math.max(data.target.screen.x, 60), data.target.screen.width - 60);
    const edgeY = Math.min(Math.max(data.target.screen.y, 80), data.target.screen.height - 120);
    context.strokeStyle = CYAN;
    context.lineWidth = 2;
    context.beginPath();
    context.arc(edgeX, edgeY, 13, 0, Math.PI * 2);
    context.stroke();
    label(context, `${Math.round(data.target.distance)} m`, edgeX, edgeY + 28, CYAN, 'center');
    return;
  }
  const { x, y } = data.target.screen;
  context.strokeStyle = CYAN;
  context.lineWidth = 2;
  context.save();
  context.translate(x, y);
  context.rotate(Math.PI / 4);
  context.strokeRect(-11, -11, 22, 22);
  context.restore();
  label(context, `${Math.round(data.target.distance)} m`, x, y + 30, CYAN, 'center');
}

/** Full frame. Order matters: panels first, then the ladder, then the markers over it. */
export function renderAvionicsHud(hud, data) {
  const { context, size } = hud;
  context.clearRect(0, 0, size.width, size.height);
  drawCockpitInstrumentPanel(context, data, size);
  drawPitchLadder(context, data, size);
  drawBankPointer(context, data, size);
  drawHeadingCompass(context, data, size);
  drawSpeedAndAltitudeTapes(context, data, size);
  drawConfigLamps(context, data, size);
  drawMissionPanel(context, data, size);
  drawTacticalRadar(context, data, size);
  drawTargetMarker(context, data);

  if (data.stall > 0) {
    const blink = Math.floor(data.elapsed * 5) % 2 === 0;
    context.font = '900 30px "DejaVu Sans", sans-serif';
    context.fillStyle = blink ? RED : AMBER;
    context.textAlign = 'center';
    context.fillText('STALL', size.width / 2, size.height * 0.36);
  }
  if (data.gear < 0.98 && data.altitude < 900 && data.verticalSpeed < -6) {
    const show = Math.floor(data.elapsed * 2.4) % 2 === 0;
    if (show) {
      context.font = '800 15px "DejaVu Sans", sans-serif';
      context.fillStyle = RED;
      context.textAlign = 'center';
      context.fillText(data.gear < 0.02 ? 'GEAR UP' : 'GEAR', size.width / 2, size.height * 0.4);
    }
  }
}

/** Cockpit furniture in the cockpit view: the glare shield, canopy bow and frame. */
export function drawCockpitInstrumentPanel(context, data, size) {
  if (data.camera !== 'cockpit') return;
  context.save();
  const shield = context.createLinearGradient(0, size.height, 0, size.height - 150);
  shield.addColorStop(0, 'rgba(9, 14, 19, 0.96)');
  shield.addColorStop(0.72, 'rgba(12, 19, 26, 0.83)');
  shield.addColorStop(1, 'rgba(12, 19, 26, 0)');
  context.fillStyle = shield;
  context.fillRect(0, size.height - 150, size.width, 150);

  context.strokeStyle = 'rgba(30, 42, 52, 0.95)';
  context.lineWidth = 16;
  context.beginPath();
  context.moveTo(size.width * 0.5 - 34, 0);
  context.lineTo(size.width * 0.5 - 62, size.height * 0.16);
  context.stroke();
  context.lineWidth = 9;
  context.beginPath();
  context.moveTo(0, size.height * 0.13);
  context.lineTo(size.width * 0.34, size.height * 0.075);
  context.moveTo(size.width, size.height * 0.13);
  context.lineTo(size.width * 0.66, size.height * 0.075);
  context.stroke();

  // Three lit standby instruments on the glare shield, mirroring the tapes above.
  const cy = size.height - 152;
  const dial = (x, draw) => {
    context.beginPath();
    context.arc(x, cy, 30, 0, Math.PI * 2);
    context.fillStyle = 'rgba(8, 20, 27, 0.94)';
    context.fill();
    context.strokeStyle = 'rgba(127, 240, 255, 0.55)';
    context.lineWidth = 1.4;
    context.stroke();
    draw(x);
  };
  dial(size.width / 2 - 130, (x) => {
    context.strokeStyle = CYAN;
    context.beginPath();
    context.arc(x, cy, 23, Math.PI * 1.15, Math.PI * 1.85);
    context.stroke();
    const angle = data.roll - Math.PI / 2;
    context.beginPath();
    context.moveTo(x, cy);
    context.lineTo(x + Math.cos(angle) * 20, cy + Math.sin(angle) * 20);
    context.strokeStyle = AMBER;
    context.stroke();
    label(context, 'ADI', x, cy + 42, CYAN, 'center');
  });
  dial(size.width / 2, (x) => {
    context.save();
    context.translate(x, cy);
    context.rotate((data.heading * Math.PI) / 180);
    context.fillStyle = AMBER;
    context.fillRect(-2, -20, 4, 20);
    context.restore();
    label(context, 'HSI', x, cy + 42, CYAN, 'center');
  });
  dial(size.width / 2 + 130, (x) => {
    context.font = '800 14px "DejaVu Sans", sans-serif';
    context.fillStyle = AMBER;
    context.textAlign = 'center';
    context.fillText(`${Math.round(data.fuel)}%`, x, cy + 5);
    label(context, 'FUEL', x, cy + 42, CYAN, 'center');
  });
  context.restore();
}
