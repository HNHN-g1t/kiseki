export class ScorePlayer {
  context;
  voices = new Set();
  position = 0;
  speed = 1;
  notes = [];
  duration = 0;

  tone = "wood";
  clicks = new Map();
  samples = new Map();
  backing = [];

  async loadPiano() {
    const pitches = [36, 45, 48, 57, 60, 69, 72, 81, 84];
    await Promise.allSettled(pitches.map(async pitch => {
      const name = (pitch % 12 ? "A" : "C") + (Math.floor(pitch / 12) - 1);
      const response = await fetch(import.meta.env.BASE_URL + name + ".mp3");
      const buffer = await this.context.decodeAudioData(await response.arrayBuffer());
      this.samples.set(pitch, buffer);
    }));
  }

  get playing() {
    return this.frame !== undefined;
  }

  setScore(notes, duration, beats = []) {
    this.beats = beats;
    this.pause();
    this.position = 0;
    this.notes = notes;
    this.duration = duration;
    this.onUpdate();
  }

  pause() {
    if (this.playing) {
      this.position = this.currentTime();
      cancelAnimationFrame(this.frame);
      this.frame = undefined;
    }
    this.stopVoices();
    this.onUpdate();
  }

  stopVoices() {
    for (const voice of this.voices) voice.stop();
    this.voices.clear();
  }

  currentTime() {
    return Math.min(this.limit, this.originPosition + Math.max(0, this.context.currentTime - this.originTime) * this.speed);
  }

  seek(position) {
    this.position = Math.max(0, Math.min(this.duration, position));
    if (this.playing) this.restart();
    this.onUpdate();
  }

  restart() {
    this.stopVoices();
    const loop = this.getRange();
    this.limit = loop?.end ?? this.duration;
    if (this.position >= this.limit || (loop && this.position < loop.start)) this.position = loop?.start ?? 0;
    const start = this.position;
    this.originPosition = start;
    this.originTime = this.context.currentTime + 0.02;
    const parts = this.ensemble ? [...this.notes, ...this.backing].sort((a, b) => a.time - b.time) : this.notes;
    this.pending = parts.filter(note => note.time < this.limit && note.time + note.duration > start);
    this.next = 0;
    this.nextBeat = this.beats.findIndex(time => time >= start);
  }

  async play() {
    this.context ??= new AudioContext();
    this.loading ??= this.loadPiano();
    await Promise.all([this.context.resume(), this.loading]);
    if (this.playing || !this.duration) return;
    this.restart();
    this.frame = requestAnimationFrame(this.tick);
  }

  tick = () => {
    this.position = this.currentTime();
    if (this.position >= this.limit) {
      const loop = this.getLoop();
      if (!loop) {
        this.pause();
        return;
      }
      this.position = loop.start;
      this.restart();
    }
    const ahead = this.position + 0.12 * this.speed;
    while (this.metronome && this.nextBeat >= 0 && this.beats[this.nextBeat] <= ahead) {
      const time = this.beats[this.nextBeat++];
      if (time < this.limit) {
        this.click(this.originTime + (time - this.originPosition) / this.speed);
      }
    }
    while (this.next < this.pending.length && this.pending[this.next].time <= ahead) {
      this.sound(this.pending[this.next++]);
    }
    this.onUpdate();
    this.frame = requestAnimationFrame(this.tick);
  };

  async previewTone() {
    this.context ??= new AudioContext();
    await this.context.resume();
    this.click(this.context.currentTime);
  }

  click(start) {
    const rate = this.context.sampleRate;
    if (!this.clicks.has(this.tone)) {
      const buffer = this.context.createBuffer(1, Math.ceil(rate * 0.2), rate);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) {
        const t = i / rate;
        const phase = 2 * Math.PI * t;
        if (this.tone === "wood") {
          // A brief impact followed by two damped wooden resonances.
          const hit = (Math.random() - 0.5) * Math.exp(-1100 * t);
          samples[i] = 0.45 * hit + 0.28 * Math.sin(phase * 1150) * Math.exp(-100 * t)
            + 0.19 * Math.sin(phase * 2570) * Math.exp(-175 * t);
        } else if (this.tone === "bell") {
          samples[i] = (0.12 * Math.sin(phase * 1320) + 0.05 * Math.sin(phase * 3540)) * Math.exp(-28 * t);
        } else {
          samples[i] = 0.16 * Math.sin(phase * 880) * Math.exp(-60 * t);
        }
      }
      this.clicks.set(this.tone, buffer);
    }
    const source = this.context.createBufferSource();
    source.buffer = this.clicks.get(this.tone);
    source.connect(this.context.destination);
    this.voices.add(source);
    source.onended = () => {
      source.disconnect();
      this.voices.delete(source);
    };
    source.start(start);
  }

  sound(note) {
    const from = Math.max(note.time, this.originPosition);
    const to = Math.min(note.time + note.duration, this.limit);
    const requested = this.originTime + (from - this.originPosition) / this.speed;
    const start = Math.max(requested, this.context.currentTime);
    const end = requested + (to - from) / this.speed;
    if (end <= start) return;
    const gain = this.context.createGain();
    let voice;
    let level;
    if (this.samples.size && note.midi >= 28 && note.midi <= 96) {
      const pitch = [...this.samples.keys()].reduce((best, key) =>
        Math.abs(key - note.midi) < Math.abs(best - note.midi) ? key : best);
      voice = this.context.createBufferSource();
      voice.buffer = this.samples.get(pitch);
      voice.playbackRate.value = 2 ** ((note.midi - pitch) / 12);
      level = note.velocity * 0.85;
    } else {
      voice = this.context.createOscillator();
      voice.type = "triangle";
      voice.frequency.value = 440 * 2 ** ((note.midi - 69) / 12);
      level = note.velocity * 0.095;
    }
    const release = 0.52;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(level, Math.min(end, start + 0.004));
    gain.gain.setValueAtTime(level, end);
    gain.gain.linearRampToValueAtTime(0, end + release);
    voice.connect(gain).connect(this.context.destination);
    this.voices.add(voice);
    voice.onended = () => {
      this.voices.delete(voice);
      voice.disconnect();
      gain.disconnect();
    };
    voice.start(start);
    voice.stop(end + release);
  }
}
