export class ScorePlayer {
  context;
  voices = new Set();
  position = 0;
  speed = 1;
  notes = [];
  duration = 0;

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
    const loop = this.getLoop();
    this.limit = loop?.end ?? this.duration;
    if (this.position >= this.limit || (loop && this.position < loop.start)) this.position = loop?.start ?? 0;
    const start = this.position;
    this.originPosition = start;
    this.originTime = this.context.currentTime + 0.02;
    this.pending = this.notes.filter(note => note.time < this.limit && note.time + note.duration > start);
    this.next = 0;
    this.nextBeat = this.beats.findIndex(time => time >= start);
  }

  async play() {
    this.context ??= new AudioContext();
    await this.context.resume();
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
        this.sound({ time, midi: 96, duration: 0.025 * this.speed, velocity: 0.85, click: true });
      }
    }
    while (this.next < this.pending.length && this.pending[this.next].time <= ahead) {
      this.sound(this.pending[this.next++]);
    }
    this.onUpdate();
    this.frame = requestAnimationFrame(this.tick);
  };

  sound(note) {
    const from = Math.max(note.time, this.originPosition);
    const to = Math.min(note.time + note.duration, this.limit);
    const requested = this.originTime + (from - this.originPosition) / this.speed;
    const start = Math.max(requested, this.context.currentTime);
    const end = requested + (to - from) / this.speed;
    if (end <= start) return;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = note.click ? "sine" : "triangle";
    oscillator.frequency.value = 440 * 2 ** ((note.midi - 69) / 12);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(note.velocity * 0.095, Math.min(end, start + 0.01));
    gain.gain.exponentialRampToValueAtTime(0.0001, end + 0.06);
    oscillator.connect(gain).connect(this.context.destination);
    this.voices.add(oscillator);
    oscillator.onended = () => {
      this.voices.delete(oscillator);
      oscillator.disconnect();
      gain.disconnect();
    };
    oscillator.start(start);
    oscillator.stop(end + 0.065);
  }
}
