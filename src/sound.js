// All sound is generated in the browser. Two moving bands of filtered surf
// sit underneath a sparse, damped string and its short room reflections.
export function createSoundscape() {
  let context, master, reverb, phraseTimer;
  let phrase = 0;
  let playing = false;
  let revision = 0, suspendTimer;
  let firing, engineTone, engineGain, engineLoad = -1;

  function initialize() {
    context = new AudioContext();
    master = context.createGain();
    master.gain.value = 0;
    master.connect(context.destination);

    const seconds = 8;
    const noise = context.createBuffer(2, context.sampleRate * seconds, context.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const samples = noise.getChannelData(channel);
      let soft = 0;
      for (let i = 0; i < samples.length; i++) {
        soft = (soft + (Math.random() * 2 - 1) * .067) / 1.067;
        samples[i] = soft * 2.9;
      }
    }

    function wash(pitch, speed, depth, stereo) {
      const wash = context.createBufferSource();
      wash.buffer = noise;
      wash.loop = true;
      wash.playbackRate.value = speed;
      const tone = context.createBiquadFilter();
      tone.type = 'bandpass';
      tone.Q.value = .56;
      tone.frequency.value = pitch;
      const level = context.createGain();
      level.gain.value = depth;
      const movement = context.createOscillator();
      movement.frequency.value = .055 + .068 * speed;
      const amount = context.createGain();
      amount.gain.value = depth * .76;
      movement.connect(amount).connect(level.gain);
      const pan = context.createStereoPanner();
      pan.pan.value = stereo;
      wash.connect(tone).connect(level).connect(pan).connect(master);
      movement.start();
      wash.start(0, speed * 2);
    }
    wash(260, .79, .18, -.4);
    wash(1040, 1.08, .12, .6);

    reverb = context.createConvolver();
    const tail = context.createBuffer(2, context.sampleRate * 2.8, context.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const samples = tail.getChannelData(ch);
      for (let i = 0; i < samples.length; i++)
        samples[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / samples.length, 3.4);
    }
    reverb.buffer = tail;
    const wet = context.createGain();
    wet.gain.value = .19;
    reverb.connect(wet).connect(master);
  }

  function pluck(frequency, time, strength) {
    // A short excitation decays into the pitch of a lossy delay line.
    const rate = context.sampleRate;
    const length = Math.round(rate / frequency);
    const ring = new Float32Array(length);
    let previous = 0;
    for (let i = 0; i < length; i++) {
      previous = .65 * previous + .35 * (Math.random() * 2 - 1);
      ring[i] = previous;
    }
    const buffer = context.createBuffer(1, rate * 5, rate);
    const output = buffer.getChannelData(0);
    for (let i = 0; i < output.length; i++) {
      const index = i % length;
      const sample = ring[index];
      ring[index] = .498 * (sample + ring[(index + 1) % length]);
      output[i] = sample * Math.min(1, i / 140) * Math.exp(-i / (rate * 2.4));
    }
    const string = context.createBufferSource();
    string.buffer = buffer;
    const gain = context.createGain();
    gain.gain.value = strength;
    string.connect(gain);
    gain.connect(master);
    gain.connect(reverb);
    string.start(time);
  }

  const chords = [[110, 164.81, 246.94], [130.81, 196, 293.66], [98, 146.83, 220], [82.41, 164.81, 196]];
  function playPhrase() {
    if (!playing) return;
    const notes = chords[phrase++ % chords.length];
    const now = context.currentTime + .3;
    pluck(notes[0], now, .215);
    pluck(notes[1], now + 1.6, .16);
    pluck(notes[2], now + 4.2, .12);
    phraseTimer = setTimeout(playPhrase, 12500);
  }

  return {
    setMotor(riding, speed) {
      if (!context) return;
      const load = riding ? Math.min(Math.abs(speed) / 5.1, 1) : -1;
      if (Math.abs(load - engineLoad) < .012) return;
      engineLoad = load;
      if (!firing) {
        firing = context.createOscillator();
        firing.type = 'sawtooth';
        engineTone = context.createBiquadFilter();
        engineTone.type = 'lowpass';
        engineTone.Q.value = .75;
        engineGain = context.createGain();
        engineGain.gain.value = 0;
        firing.connect(engineTone).connect(engineGain).connect(master);
        firing.start();
      }
      const now = context.currentTime;
      firing.frequency.setTargetAtTime(29 + 57*Math.max(load,0), now, .12);
      engineTone.frequency.setTargetAtTime(135 + 370*Math.max(load,0), now, .18);
      engineGain.gain.setTargetAtTime(riding ? .068 + .06*load : 0, now, .14);
    },
    async setPlaying(value) {
      playing = value;
      const current = ++revision;
      clearTimeout(phraseTimer);
      clearTimeout(suspendTimer);
      if (!value && !context) return;
      if (!context) initialize();
      if (value && context.state !== 'running') await context.resume();
      if (current !== revision) return;
      const now = context.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setTargetAtTime(playing ? .56 : 0, now, playing ? .7 : .14);
      if (playing) playPhrase();
      else suspendTimer = setTimeout(() => {
        if (current === revision) void context.suspend().catch(() => {});
      }, 1100);
    },
  };
}
