const labels = ["ド", "ド♯", "レ", "レ♯", "ミ", "ファ", "ファ♯", "ソ", "ソ♯", "ラ", "ラ♯", "シ"];
const blackKeys = new Set([1, 3, 6, 8, 10]);

export class KeyboardGuide {
  constructor(keyboard, solfege) {
    this.keyboard = keyboard;
    this.solfege = solfege;
    this.keys = new Map();
  }

  draw(first, octaves = 2) {
    this.first = first;
    this.keys.clear();
    this.keyboard.replaceChildren();
    this.keyboard.style.setProperty("--white", `calc(100% / ${octaves * 7 + 1})`);
    let whiteIndex = 0;
    for (let pitch = first; pitch <= first + octaves * 12; pitch++) {
      const black = blackKeys.has(pitch % 12);
      const key = document.createElement("span");
      key.className = black ? "key black" : "key white";
      key.setAttribute("aria-hidden", "true");
      if (black) key.style.setProperty("--left", `calc(var(--white) * ${whiteIndex})`);
      else {
        key.textContent = labels[pitch % 12];
        whiteIndex++;
      }
      this.keys.set(pitch, key);
      this.keyboard.append(key);
    }
  }

  update(notes, time) {
    const pitches = [...new Set(notes.filter(note =>
      note.time <= time && note.time + note.duration > time
    ).map(note => note.midi))].sort((a, b) => a - b);
    if (this.first === undefined || pitches.some(pitch => pitch < this.first || pitch > this.first + 24)) {
      this.draw(Math.floor((pitches[0] ?? 60) / 12) * 12);
    }
    for (const [pitch, key] of this.keys) key.classList.toggle("lit", pitches.includes(pitch));
    const text = pitches.map(pitch => labels[pitch % 12]).join("・") || "—";
    if (this.solfege.value !== text) this.solfege.value = text;
  }
}

export class SheetPlayhead {
  constructor(sheet, timemap) {
    this.sheet = sheet;
    this.lines = [...sheet.querySelectorAll(".system")];
    this.bar = document.createElement("div");
    this.bar.className = "playhead";
    this.bar.setAttribute("aria-hidden", "true");
    sheet.append(this.bar);
    this.anchors = timemap.flatMap(entry => {
      const anchor = [...(entry.on ?? []), ...(entry.restsOn ?? []), entry.measureOn]
        .map(id => document.getElementById(id))
        .find(node => sheet.contains(node));
      const system = anchor?.closest(".system");
      return system ? [{ time: entry.tstamp / 1000, anchor, system }] : [];
    });
  }

  // Reserve a fixed tap row above each system, independent of SVG scale.
  layout() {
    const origin = this.sheet.getBoundingClientRect();
    for (const page of this.sheet.querySelectorAll(":scope > svg")) {
      const systems = [...page.querySelectorAll(".system")];
      page.style.marginBottom = systems.length * 38 + "px";
      systems.forEach((system, index) => {
        const scale = system.getScreenCTM()?.d;
        if (!scale) return;
        system.style.translate = "0 " + ((index + 1) * 38 / scale) + "px";
        const top = system.getBoundingClientRect().top - origin.top - 35;
        for (const measure of system.querySelectorAll(".measure")) {
          const button = this.buttons.get(measure);
          if (!button) continue;
          const left = measure.getBoundingClientRect().left - origin.left;
          button.style.left = Math.max(0, left) + "px";
          button.style.top = top + "px";
        }
      });
    }
  }

  reveal() {
    if (!this.system) return;
    const next = this.lines[this.lines.indexOf(this.system) + 1] ?? this.system;
    const top = this.system.getBoundingClientRect().top;
    const margin = document.getElementById("guide").offsetHeight + 46;
    if (top < margin || next.getBoundingClientRect().bottom > innerHeight - 12) {
      window.scrollBy(0, top - margin);
    }
  }

  update(time, playing) {
    let low = 0;
    let high = this.anchors.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (this.anchors[middle].time <= time + 0.0005) low = middle + 1;
      else high = middle;
    }
    const from = this.anchors[Math.max(low - 1, 0)];
    const to = this.anchors[low];
    this.bar.hidden = !from;
    if (!from) return;
    const sheet = this.sheet.getBoundingClientRect();
    const line = from.system.getBoundingClientRect();
    const staffNodes = [...from.system.querySelectorAll(".staff")];
    const firstStaff = staffNodes[0]?.getBoundingClientRect() ?? line;
    const lastStaff = staffNodes.at(-1)?.getBoundingClientRect() ?? line;
    const left = from.anchor.getBoundingClientRect().left;
    const right = to?.system === from.system ? to.anchor.getBoundingClientRect().left : line.right;
    const progress = to && to.time > from.time
      ? Math.max(0, Math.min(1, (time - from.time) / (to.time - from.time)))
      : 0;
    this.bar.style.left = `${left + (Math.max(left, right) - left) * progress - sheet.left}px`;
    this.bar.style.top = `${firstStaff.top - sheet.top - 3}px`;
    this.bar.style.height = `${lastStaff.bottom - firstStaff.top + 6}px`;
    const changed = this.system !== from.system;
    this.system = from.system;
    if (playing && changed) this.reveal();
  }
}
