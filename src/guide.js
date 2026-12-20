import { spaceMeasures } from "./spacing.js";
const labels = ["ド", "ド♯", "レ", "レ♯", "ミ", "ファ", "ファ♯", "ソ", "ソ♯", "ラ", "ラ♯", "シ"];
const blackKeys = new Set([1, 3, 6, 8, 10]);

export class KeyboardGuide {
  constructor(keyboard, solfege) {
    this.keyboard = keyboard;
    this.solfege = solfege;
    this.keys = new Map();
  }

  draw(first) {
    this.first = first;
    this.keys.clear();
    this.attacks = new Map();
    this.keyboard.replaceChildren();
    this.keyboard.style.setProperty("--white", "calc(100% / 19)");
    let whiteIndex = 0;
    for (let pitch = first; pitch <= first + 31; pitch++) {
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
    const sounding = new Map();
    for (const note of notes) {
      if (note.time > time) break;
      if (note.time + note.duration > time) sounding.set(note.midi, note.time);
    }
    const pitches = [...sounding.keys()].sort((a, b) => a - b);
    if (this.first === undefined || pitches.some(pitch => pitch < this.first || pitch > this.first + 31)) {
      this.draw(53 + 12 * Math.floor(((pitches[0] ?? 60) - 53) / 12));
    }
    for (const [pitch, key] of this.keys) {
      key.classList.toggle("lit", sounding.has(pitch));
      if (sounding.has(pitch) && this.attacks.get(pitch) !== sounding.get(pitch)) {
        key.getAnimations().forEach(animation => animation.cancel());
        key.animate([
          { backgroundColor: "#bc357e", boxShadow: "inset 0 -8px #8e2468" },
          { backgroundColor: "#ffd479", offset: 0.42 },
          { boxShadow: "none" }
        ], { duration: 105 });
      }
    }
    this.attacks = sounding;
    const text = this.flat && pitches.length === 1
      ? this.flat.replace("♭", "\n♭")
      : pitches.map(pitch => labels[pitch % 12].replace("♯", "\n♯")).join("・") || "—";
    if (this.solfege.value !== text) this.solfege.value = text;
  }
}

export class SheetPlayhead {
  constructor(sheet, timemap, duration, performanceTime) {
    this.sheet = sheet;
    this.horizontal = document.body.classList.contains("keys-mode");
    sheet.style.transform = "";
    sheet.style.width = "";
    this.spacing = this.horizontal && spaceMeasures(sheet, timemap, duration, performanceTime);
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
    if (this.horizontal) {
      const svg = this.sheet.querySelector("svg");
      const view = svg.viewBox.baseVal;
      const height = Math.min(210, Math.max(110, innerHeight * 0.22));
      if (this.spacing) {
        // Keep the rendered surface viewport-sized even on long, high-DPI scores.
        const width = this.sheet.parentElement.clientWidth;
        if (!width) return;
        this.viewport = svg.querySelector(".definition-scale").viewBox.baseVal;
        this.pixelsPerUnit = height / this.viewport.height;
        this.viewport.width = width / this.pixelsPerUnit;
        view.width = width * view.height / height;
        this.sheet.style.width = "100%";
      } else {
        this.sheet.style.width = height * view.width / view.height + "px";
      }
    }
    const origin = this.sheet.getBoundingClientRect();
    for (const page of this.sheet.querySelectorAll(":scope > svg")) {
      const systems = [...page.querySelectorAll(".system")];
      page.style.marginBottom = this.horizontal ? "0" : systems.length * 38 + "px";
      systems.forEach((system, index) => {
        const scale = system.getScreenCTM()?.d;
        if (!scale) return;
        system.style.translate = this.horizontal ? "none" : "0 " + ((index + 1) * 38 / scale) + "px";
        const top = system.getBoundingClientRect().top - origin.top - 35;
        for (const measure of system.querySelectorAll(".measure")) {
          const button = this.buttons.get(measure);
          if (!button) continue;
          const left = this.spacing ? 0 : measure.getBoundingClientRect().left - origin.left;
          button.style.left = Math.max(0, left) + "px";
          button.style.top = top + "px";
        }
      });
    }
  }

  reveal() {
    if (this.horizontal) {
      this.sheet.closest(".stage").scrollIntoView({ block: "start" });
      return;
    }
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
    const staffNodes = [...(this.horizontal ? from.anchor.closest(".measure") ?? from.system : from.system).querySelectorAll(".staff")];
    const firstStaff = staffNodes[0]?.getBoundingClientRect() ?? line;
    const lastStaff = staffNodes.at(-1)?.getBoundingClientRect() ?? line;
    const left = from.anchor.getBoundingClientRect().left;
    const right = to?.system === from.system ? to.anchor.getBoundingClientRect().left : line.right;
    const progress = to && to.time > from.time
      ? Math.max(0, Math.min(1, (time - from.time) / (to.time - from.time)))
      : 0;
    const focus = this.sheet.parentElement.clientWidth * 0.24;
    if (this.spacing) {
      if (!this.viewport) return;
      const start = this.spacing.scroll(time, this.viewport.width);
      this.viewport.x = start;
      this.bar.style.left = (this.spacing.position(time) - start) * this.pixelsPerUnit + "px";
      for (const [measure, button] of this.buttons) {
        const x = (this.spacing.offset(measure.id) - start) * this.pixelsPerUnit;
        const outside = x < -45 || x > sheet.width;
        if (button.hidden !== outside) button.hidden = outside;
        if (!outside) button.style.left = x + "px";
      }
    } else {
      const x = left + (Math.max(left, right) - left) * progress - sheet.left;
      this.bar.style.left = x + "px";
      if (this.horizontal) this.sheet.style.transform = `translate3d(${focus - x}px,0,0)`;
    }
    const staffHeight = lastStaff.bottom - firstStaff.top + 6;
    this.bar.style.top = (firstStaff.top - sheet.top - 3 - staffHeight / 4) + "px";
    this.bar.style.height = staffHeight * 1.5 + "px";
    const changed = this.system !== from.system;
    this.system = from.system;
    if (playing && changed) this.reveal();
  }
}
