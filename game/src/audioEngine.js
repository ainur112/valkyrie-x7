// The sound of the jet, all of it synthesised on first input: two turbines, wind noise that follows
// airspeed, the stall horn, the gate chime and the impact. Nothing is loaded and nothing plays
// until the sortie starts, so the page never asks for a file.
let context = null;
let master = null;
let turbineNodes = [];
let windGain = null;
let hornGain = null;

function noiseBuffer(audio) {
  const buffer = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
  const channel = buffer.getChannelData(0);
  let last = 0;
  for (let index = 0; index < channel.length; index += 1) {
    // Pink-ish noise: a one-pole low pass over white noise reads as airflow, not hiss.
    const white = (Math.sin(index * 12.9898) * 43758.5453) % 1;
    last = last * 0.86 + (white - 0.5) * 0.14;
    channel[index] = last * 3.4;
  }
  return buffer;
}

export function initWebAudioEngine() {
  if (context) {
    if (context.state === 'suspended') context.resume();
    return context;
  }
  const AudioCtor = window.AudioContext ?? window.webkitAudioContext;
  if (!AudioCtor) return null;
  context = new AudioCtor();
  master = context.createGain();
  master.gain.value = 0.5;
  master.connect(context.destination);

  for (const detune of [0, 7]) {
    const osc = context.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 62 + detune;
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 620;
    const gain = context.createGain();
    gain.gain.value = 0;
    osc.connect(filter).connect(gain).connect(master);
    osc.start();
    turbineNodes.push({ osc, gain, filter, detune });
  }

  const wind = context.createBufferSource();
  wind.buffer = noiseBuffer(context);
  wind.loop = true;
  const windFilter = context.createBiquadFilter();
  windFilter.type = 'bandpass';
  windFilter.frequency.value = 900;
  windFilter.Q.value = 0.6;
  windGain = context.createGain();
  windGain.gain.value = 0;
  wind.connect(windFilter).connect(windGain).connect(master);
  wind.start();

  const horn = context.createOscillator();
  horn.type = 'square';
  horn.frequency.value = 620;
  hornGain = context.createGain();
  hornGain.gain.value = 0;
  horn.connect(hornGain).connect(master);
  horn.start();

  return context;
}

/** Turbine pitch and wind follow throttle and airspeed, the horn follows angle of attack. */
export function updateTurbineAndWindAudio(throttle, airspeed, stall) {
  if (!context) return;
  const now = context.currentTime;
  for (const node of turbineNodes) {
    node.osc.frequency.setTargetAtTime(58 + throttle * 128 + node.detune * 4, now, 0.12);
    node.filter.frequency.setTargetAtTime(420 + throttle * 1500, now, 0.15);
    node.gain.gain.setTargetAtTime(0.035 + throttle * 0.1, now, 0.14);
  }
  windGain.gain.setTargetAtTime(Math.min(0.16, airspeed / 2200), now, 0.2);
  hornGain.gain.setTargetAtTime(stall > 0 ? 0.045 + Math.sin(now * 18) * 0.02 : 0, now, 0.05);
}

export function playStallAlarm(intensity) {
  if (!context) return;
  const osc = context.createOscillator();
  const gain = context.createGain();
  osc.type = 'triangle';
  osc.frequency.value = 540 + intensity * 220;
  gain.gain.value = 0.09;
  osc.connect(gain).connect(master);
  osc.start();
  osc.stop(context.currentTime + 0.16);
}

export function playRingCaptureChime(step = 0) {
  if (!context) return;
  const base = 640 + Math.min(8, step) * 48;
  for (const [index, ratio] of [1, 1.5].entries()) {
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = 'sine';
    osc.frequency.value = base * ratio;
    gain.gain.setValueAtTime(0.0001, context.currentTime + index * 0.05);
    gain.gain.exponentialRampToValueAtTime(0.11, context.currentTime + index * 0.05 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + index * 0.05 + 0.28);
    osc.connect(gain).connect(master);
    osc.start(context.currentTime + index * 0.05);
    osc.stop(context.currentTime + index * 0.05 + 0.3);
  }
}

export function playTouchdownImpact(strength = 1) {
  if (!context) return;
  const source = context.createBufferSource();
  source.buffer = noiseBuffer(context);
  const filter = context.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 240 + strength * 500;
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.18 + strength * 0.22, context.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.5 + strength * 0.5);
  source.connect(filter).connect(gain).connect(master);
  source.start();
  source.stop(context.currentTime + 1.1);
}
