// Verovio engraves in nested SVG units. Move whole glyphs, stretching only
// the staff lines and connectors so short and long notes retain their shapes.
const barWidth = 8400;
const lead = 3000;
const inset = 185;

function translate(element, distance) {
  element.setAttribute("transform", "translate(" + distance + " 0) " + (element.getAttribute("transform") || ""));
}

export function spaceMeasures(sheet, timemap, duration, performanceTime) {
  const entries = timemap.filter(entry => entry.measureOn);
  const starts = entries.map(entry => entry.tstamp / 1000);
  const events = new Map();
  for (const entry of timemap) {
    for (const id of [...(entry.on ?? []), ...(entry.restsOn ?? [])]) {
      if (!events.has(id)) events.set(id, entry.tstamp / 1000);
    }
  }
  const svg = sheet.querySelector("svg");
  const nested = svg.querySelector(".definition-scale");
  const bars = [...sheet.querySelectorAll(".measure")];
  if (!nested || !bars.length) return null;
  const scale = svg.viewBox.baseVal.height / nested.viewBox.baseVal.height;
  const offsets = new Map();
  const geometry = bars.map(bar => {
    const staff = bar.querySelector(".staff > path");
    return staff?.getBBox();
  });
  if (geometry.some(box => !box?.width)) return null;

  // Batch SVG measurements before writing any transforms to avoid a full
  // document layout for every individual note.
  const boxes = new Map();
  for (const node of sheet.querySelectorAll(".notehead,.note,.rest,.mRest,.staff > path,.barLine,.harm,.ledgerLines > path,.tie path,.slur path")) {
    boxes.set(node, node.getBBox());
  }
  bars.forEach((bar, index) => {
    const { x, width } = geometry[index];
    const target = lead + index * barWidth;
    offsets.set(bar.id, target);
    const shift = target - x;
    const entry = entries.findIndex(item => item.measureOn === bar.id);
    const start = starts[entry];
    const end = starts[entry + 1] ?? duration;
    const anchors = [];
    for (const symbol of bar.querySelectorAll(".note, .rest, .mRest")) {
      const head = symbol.querySelector(".notehead") ?? symbol;
      const box = boxes.get(head);
      const center = box.x + box.width / 2;
      const onset = events.get(symbol.id);
      const fraction = onset === undefined || end <= start
        ? (center - x) / width
        : (performanceTime(onset) - start) / (end - start);
      const position = target + inset + fraction * barWidth;
      for (const lyric of symbol.querySelectorAll(".syl text")) {
        lyric.setAttribute("text-anchor", "middle");
        lyric.setAttribute("x", center);
        for (const sign of lyric.querySelectorAll("tspan[dy]")) sign.setAttribute("x", center);
      }
      anchors.push({ center, position });
      translate(symbol, position - center);
    }
    const nearestOffset = value => {
      if (!anchors.length) return shift;
      const closest = anchors.reduce((a, b) => Math.abs(a.center - value) < Math.abs(b.center - value) ? a : b);
      return closest.position - closest.center;
    };
    for (const path of bar.querySelectorAll(".staff > path")) {
      const y = boxes.get(path).y;
      if (index === 0) {
        const header = path.cloneNode(false);
        header.setAttribute("d", "M0 " + y + " H" + lead);
        bar.before(header);
      }
      path.setAttribute("d", "M" + target + " " + y + " H" + (target + barWidth));
    }
    for (const line of bar.querySelectorAll(".barLine")) {
      const left = boxes.get(line).x < x + width / 2;
      translate(line, shift + (left ? 0 : barWidth - width));
    }
    for (const label of bar.querySelectorAll(".reh, .tempo, .harm, .meterSig, .keySig, .clef, .fermata")) {
      if (index === 0 && !label.matches(".harm")) continue;
      translate(label, label.matches(".harm, .fermata") ? nearestOffset(label.getBBox().x) : shift);
    }
    for (const line of bar.querySelectorAll(".ledgerLines > path")) {
      const box = boxes.get(line);
      translate(line, nearestOffset(box.x + box.width / 2));
    }
    for (const beam of bar.querySelectorAll(".beam > polygon")) {
      for (const point of beam.points) point.x += nearestOffset(point.x);
    }
    for (const curve of bar.querySelectorAll(".tie path, .slur path")) {
      const box = boxes.get(curve);
      const left = nearestOffset(box.x);
      const right = nearestOffset(box.x + box.width);
      const stretch = 1 + (right - left) / box.width;
      curve.setAttribute("transform", `translate(${box.x + left} 0) scale(${stretch} 1) translate(${-box.x} 0)`);
    }
  });
  nested.viewBox.baseVal.width = lead + bars.length * barWidth + 1000;
  svg.viewBox.baseVal.width = nested.viewBox.baseVal.width * scale;
  const margin = svg.querySelector(".page-margin").transform.baseVal.getItem(0).matrix.e;
  // The viewport follows one straight timeline. The marker follows actual
  // downbeats, including short bars, without speeding up the whole score.
  const distance = entries.length * barWidth;
  const origin = lead + margin + inset;
  const drift = starts.map((start, index) => index * barWidth - start / duration * distance);
  const early = Math.min(0, ...drift);
  const late = Math.max(0, ...drift);
  return {
    scroll(time, width) {
      const focus = Math.max(width * 0.24, width * 0.12 - early);
      const start = origin + distance * time / duration - focus;
      if (focus + late < width * 0.9) return start;
      // Keep the marker visible on narrow screens and repeated passages.
      const position = this.position(time);
      return Math.max(position - width * 0.9, Math.min(position - width * 0.1, start));
    },
    offset: id => offsets.get(id) + margin,
    position(time) {
      const index = Math.max(0, starts.findLastIndex(start => start <= time));
      const length = (starts[index + 1] ?? duration) - starts[index];
      const progress = length > 0 ? Math.min(1, (time - starts[index]) / length) : 0;
      return this.offset(entries[index].measureOn) + inset + progress * barWidth;
    }
  };
}
