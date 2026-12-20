import createVerovio from "verovio/wasm";
import { VerovioToolkit } from "verovio/esm";
import midiPackage from "@tonejs/midi";
import DOMPurify from "dompurify";
import { ScorePlayer } from "./audio.js";
import { loadScores, saveScore, deleteScore } from "./storage.js";
import { KeyboardGuide, SheetPlayhead } from "./guide.js";
import { updateHand } from "./hand.js";
import "./style.css";
import "./floating.js";

const { Midi } = midiPackage;
DOMPurify.addHook("uponSanitizeAttribute", (node, attribute) => {
  if (node.localName === "use" && ["href", "xlink:href"].includes(attribute.attrName)) {
    attribute.keepAttr = /^#[\w.-]+$/.test(attribute.attrValue);
  }
});
const byId = id => document.getElementById(id);
const ui = Object.fromEntries(
  ["file", "message", "library", "title", "format", "player", "sheet", "play", "reset",
    "speed", "seek", "elapsed", "total", "repeat", "start", "end", "open-pdf",
    "piece-detail", "chords-label", "chords", "guide", "solfege", "keyboard"]
    .map(id => [id, byId(id)])
);
const repertoire = [
  { id: "kiseki-upper", name: "キセキ（上パート）", detail: "課題曲 · GReeeeN／山下国俊 編曲 · ト長調", assignment: true },
  { id: "kiseki-lower", name: "キセキ（下パート）", detail: "課題曲 · GReeeeN／山下国俊 編曲 · ト長調", assignment: true },
  {"id": "scale", "name": "ドレミの指づかい", "detail": "右手の基礎練習"},
  {"id": "birthday", "name": "ハッピーバースデー", "detail": "3拍子"},
  {"id": "farewell", "name": "今日の日はさようなら", "detail": "練習用の抜粋"},
  {"id": "roads", "name": "カントリーロード", "detail": "サビの練習"},
  {"id": "castle", "name": "君をのせて", "detail": "冒頭の練習 · イ短調"},
  {"id": "star", "name": "きらきら星", "detail": "4拍子"},
  {"id": "frog", "name": "かえるの合唱", "detail": "4拍子"},
  {"id": "mary", "name": "メリーさんのひつじ", "detail": "4拍子"},
  {"id": "butterfly", "name": "ちょうちょう", "detail": "4拍子"},
  {"id": "bird", "name": "むすんでひらいて", "detail": "4拍子"},
  {"id": "london", "name": "ロンドン橋", "detail": "4拍子"},

  { id: "canon", name: "カノン", detail: "パッヘルベル · 主旋律（第3〜14小節）" },
  { id: "variation", name: "カノン・変奏", detail: "パッヘルベル · 第27〜30小節" },
  { id: "joy", name: "よろこびの歌", detail: "ベートーヴェン · 交響曲第9番より" }
];
const sample = repertoire[0];
let scores = [...repertoire];
let selected = sample.id;
let selection = 0;
let engine;
let playhead;
const keyboard = new KeyboardGuide(ui.keyboard, ui.solfege);
const imageTypes = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
let pdfUrl;
let active = [];
let highlightedTime = -1;
const player = new ScorePlayer();
const bounds = { start: 0, end: 0 };
player.getLoop = () => ui.repeat.checked ? bounds : null;
let measures = [];
let measureButtons = [];
let currentButton;
let winkMeasure = -1;
// Simple accompaniment for the two melodion parts, in playback order.
const verse = "G D Em C G D Em D";
const chorus = "G D Em Bm C G D";
const kisekiChords = [
  "G D Em C G D C D",
  "G D Em C G D C G",
  verse, chorus, "D",
  "G D C G D C Cm D",
  verse, chorus, "D G Em D C",
  "G C G D C G D D G C D G"
].join(" ").split(" ");
const section = byId("section");
player.getRange = () => ui.repeat.checked || section.value ? bounds : null;
player.onUpdate = updatePlayer;

function switchTab(library) {
  if (library) player.pause();
  document.querySelector(".workspace").hidden = library;
  document.querySelector(".library").hidden = !library;
  byId("library-tab").setAttribute("aria-pressed", String(library));
  byId("practice-tab").setAttribute("aria-pressed", String(!library));
  if (!library) playhead?.update(keyboardMode ? player.position : scorePosition(), false);
}

byId("practice-tab").onclick = () => switchTab(false);
byId("library-tab").onclick = () => switchTab(true);

function setupSections() {
  section.replaceChildren(new Option("全曲", ""));
  if (byId("practice-section").hidden) return;
  const parts = [["前奏",1], ["A",9], ["B",17], ["C",25], ["1番かっこ",32],
    ["D",33], ["B 再",41], ["C 再",49], ["2番かっこ",56], ["E",61]];
  function add(label, first, last) {
    const option = new Option(label, first + "-" + last);
    option.dataset.start = measures[first - 1];
    option.dataset.end = measures[last] ?? player.duration;
    section.add(option);
  }
  parts.forEach(([name, first], index) => {
    const last = (parts[index + 1]?.[1] ?? measures.length + 1) - 1;
    add(name + " 全体", first, last);
    if (last - first < 4) return;
    for (let start = first; start <= last; start += 4) {
      const end = Math.min(start + 3, last);
      add(name + " " + start + (start === end ? "" : "〜" + end) + "小節", start, end);
    }
  });
  for (const [label, beat, end] of [["最初の音から",16,32], ["A の入りから",47,64]]) {
    const option = new Option(label, label);
    option.dataset.start = player.beats[beat];
    option.dataset.end = player.beats[end];
    section.add(option);
  }
}

function currentMeasure() {
  const range = player.getRange();
  const time = range && player.position === range.end ? range.end - 0.002 : player.position;
  return Math.max(0, measures.findLastIndex(start => start <= time + 0.0005));
}

function jump(delta) {
  const target = measures[currentMeasure() + delta];
  if (target === undefined) return;
  seekFreely(target);
  playhead?.reveal();
}

function seekFreely(time) {
  if (player.getRange() && (time < bounds.start || time >= bounds.end)) {
    section.value = "";
    ui.repeat.checked = false;
    bounds.start = 0;
    bounds.end = player.duration;
    updateBounds();
  }
  player.seek(time);
}

byId("previous").onclick = () => jump(-1);
byId("next").onclick = () => jump(1);

const timeLabel = seconds => {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};

// The printed shuffle mark divides each eighth note in a 2:1 ratio.
function shuffleTime(time, inverse = false) {
  const eighth = 30 / 92;
  const pair = Math.floor(time / eighth);
  const phase = time / eighth - pair;
  const from = inverse ? 2 / 3 : 0.5;
  const to = inverse ? 0.5 : 2 / 3;
  const shifted = phase < from ? phase * to / from : to + (phase - from) * (1 - to) / (1 - from);
  return (pair + shifted) * eighth;
}

function scorePosition() {
  return byId("practice-section").hidden ? player.position : shuffleTime(player.position, true);
}

function updatePlayer() {
  ui.play.textContent = player.playing ? "Ⅱ 一時停止" : "▶ 再生";
  ui.seek.value = player.position;
  ui.elapsed.textContent = timeLabel(player.position);
  playhead?.update(keyboardMode ? player.position : scorePosition(), player.playing);
  const beat = player.beats?.findLastIndex(time => time <= player.position) ?? -1;
  if (beat >= 0) {
    const length = (player.beats[beat + 1] ?? player.duration) - player.beats[beat];
    const phase = beat + (player.position - player.beats[beat]) / length;
    const angle = player.playing ? 26 * Math.cos(Math.PI * phase) : 0;
    byId("arm").style.transform = `rotate(${angle}deg)`;
  }
  const measure = currentMeasure();
  if (player.playing && measure !== winkMeasure) {
    byId("eye").animate([
      { transform: "scaleY(1)" }, { transform: "scaleY(.09)", offset: .32 },
      { transform: "scaleY(.09)", offset: .62 }, { transform: "scaleY(1)" }
    ], { duration: 320 });
  }
  winkMeasure = player.playing ? measure : -1;
  const counter = (measure + 1) + "/" + measures.length;
  if (byId("measure").value !== counter) byId("measure").value = counter;
  const button = measureButtons[measure];
  if (button !== currentButton) {
    currentButton?.removeAttribute("aria-current");
    button?.setAttribute("aria-current", "true");
    currentButton = button;
  }
  byId("previous").disabled = measure === 0;
  byId("next").disabled = measure >= measures.length - 1;
  if (ui.player.hidden || !engine) return;
  const time = Math.floor(player.position * 48);
  if (time !== highlightedTime || !player.playing) {
    highlightedTime = time;
    if (selected === "scale") updateHand(player.notes, player.position);
    for (const node of active) node.classList.remove("playing");
    const notes = engine.getElementsAtTime(Math.round(scorePosition() * 1000)).notes;
    active = (notes ?? []).map(id => document.getElementById(id)).filter(node => ui.sheet.contains(node));
    for (const node of active) node.classList.add("playing");
    const written = active[0]?.querySelector(".syl")?.textContent.replace(/\s/g, "");
    keyboard.flat = active.length === 1 && written?.endsWith("♭") ? written : null;
  }
  keyboard.update(player.notes, player.position + 0.0001);
}

function updateBounds() {
  ui.start.querySelector("span").textContent = timeLabel(bounds.start);
  ui.end.querySelector("span").textContent = timeLabel(bounds.end);
}

function renderLibrary() {
  ui.library.replaceChildren();
  for (const score of scores) {
    const row = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "track";
    button.setAttribute("aria-current", String(score.id === selected));
    const icon = document.createElement("i");
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = score.type === "pdf" || imageTypes[score.type] ? "▤" : "♪";
    const name = document.createElement("span");
    name.textContent = score.name;
    button.append(icon, name);
    button.onclick = () => showScore(score);
    row.append(button);
    if (score.file) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "remove";
      remove.textContent = "×";
      remove.setAttribute("aria-label", score.name + "を削除");
      remove.onclick = async () => {
        if (!confirm(`「${score.name}」を楽譜棚から削除しますか？`)) return;
        try {
          await deleteScore(score.id);
          scores = scores.filter(item => item.id !== score.id);
          if (selected === score.id) void showScore(sample);
          else renderLibrary();
        } catch {
          ui.message.textContent = "楽譜を削除できませんでした。";
        }
      };
      row.append(remove);
    }
    ui.library.append(row);
  }
}

let keyboardMode = false;
let verovioModule;
function arrange(toolkit, source) {
  const doc = new DOMParser().parseFromString(source, "application/xml");
  doc.querySelectorAll("sb,pb").forEach(node => node.remove());
  const count = Number(byId("bars").value);
  doc.querySelectorAll("measure").forEach((measure, index) => {
    if (!keyboardMode && index && index % count === 0) measure.before(doc.createElementNS(measure.namespaceURI, "sb"));
  });
  toolkit.setOptions({ inputFrom: "mei", breaks: keyboardMode ? "none" : "encoded", pageWidth: count * 415 + 80, lyricSize: 3.4 });
  if (!toolkit.loadData(new XMLSerializer().serializeToString(doc))) throw new Error("改行できませんでした。");
  return Array.from({ length: toolkit.getPageCount() }, (_, index) => {
    const page = DOMPurify.sanitize(toolkit.renderToSVG(index + 1), {
      USE_PROFILES: { svg: true }, ADD_TAGS: ["use"], RETURN_DOM_FRAGMENT: true
    });
    for (const text of page.querySelectorAll(".syl tspan")) {
      const value = text.textContent.trim();
      if (!text.children.length && /[♯♭#]$/.test(value)) {
        const parent = text.closest("text");
        const sign = document.createElementNS("http://www.w3.org/2000/svg", "tspan");
        sign.setAttribute("x", parent.getAttribute("x"));
        sign.setAttribute("dy", "1em");
        sign.setAttribute("font-size", text.getAttribute("font-size"));
        sign.textContent = value.slice(-1);
        text.textContent = value.slice(0, -1);
        text.after(sign);
      }
      if (text.children.length || text.textContent.trim() !== "ファ") continue;
      const small = document.createElementNS("http://www.w3.org/2000/svg", "tspan");
      small.setAttribute("font-size", "78%");
      small.setAttribute("dx", "-0.25em");
      small.textContent = "ァ";
      text.replaceChildren("フ", small);
    }
    return page;
  });
}

function canonBacking({ beats, duration, notes }, imitate) {
  const bass = [48, 43, 45, 40, 41, 36, 41, 43];
  const thirds = [64, 59, 60, 55, 57, 52, 57, 59];
  const cadence = beats.length - 4;
  const backing = beats.flatMap((time, index) => {
    const chord = index >= cadence ? 0 : Math.floor(index / 2) % 8;
    const end = beats[index + 1] ?? duration;
    const parts = [{ midi: index % 2 ? thirds[chord] : bass[chord] + 7,
      time, duration: end - time, velocity: 0.18 }];
    if (index % 2 === 0) {
      parts.push({ midi: bass[chord], time, duration: (beats[index + 2] ?? duration) - time, velocity: 0.32 });
    }
    return parts;
  });
  // The second violin enters one complete bass cycle after the first.
  if (imitate) {
    for (const note of notes) {
      const time = note.time + beats[16];
      if (time >= beats[cadence] - 0.001) break;
      backing.push({ midi: note.midi, time, duration: note.duration, velocity: 0.23 });
    }
  }
  return backing;
}

let layoutSource;
let baseTempo = 88;
player.ensemble = true;

async function readScore(score) {
  if (imageTypes[score.type]) {
    try {
      const image = await createImageBitmap(score.file);
      image.close();
      return {};
    } catch {
      throw new Error("写真を読み込めませんでした。JPEG、PNG、WebPの画像を選んでください。");
    }
  }
  if (score.type === "pdf") {
    const signature = await score.file.slice(0, 5).text();
    if (signature !== "%PDF-") throw new Error("PDFファイルを読み込めませんでした。");
    return {};
  }

  const blob = score.file ?? await fetch(import.meta.env.BASE_URL + score.id + ".musicxml").then(response => {
    if (!response.ok) throw new Error("サンプル楽譜を読み込めませんでした。");
    return response.blob();
  });
  verovioModule ??= createVerovio();
  const toolkit = new VerovioToolkit(await verovioModule);
  try {
    toolkit.setOptions({
      inputFrom: "musicxml", adjustPageHeight: true, pageWidth: score.file ? 1100 : 850, lyricSize: 4.5,
      scale: 45, svgViewBox: true, header: "none", footer: "none", breaks: "auto"
    });
    const loaded = score.type === "mxl"
      ? toolkit.loadZipDataBuffer(await blob.arrayBuffer())
      : toolkit.loadData(await blob.text());
    const pageCount = toolkit.getPageCount();
    if (!loaded || !pageCount) throw new Error("MusicXMLの楽譜を読み込めませんでした。");
    const source = toolkit.getMEI();
    const pages = arrange(toolkit, source);
    const binary = Uint8Array.from(atob(toolkit.renderToMIDI()), character => character.charCodeAt(0));
    const midi = new Midi(binary);
    const notes = midi.tracks.flatMap(track => track.notes).sort((a, b) => a.time - b.time);
    const beats = [];
    for (let tick = 0; tick < midi.durationTicks; tick += midi.header.ppq) {
      beats.push(midi.header.ticksToSeconds(tick));
    }
    const performance = score.assignment ? notes.map(note => {
      const time = shuffleTime(note.time);
      return { midi: note.midi, velocity: note.velocity, time, duration: shuffleTime(note.time + note.duration) - time };
    }) : notes;
    return { toolkit, source, pages, notes: performance, beats, duration: midi.duration, timemap: toolkit.renderToTimemap({ includeMeasures: true, includeRests: true }) };
  } catch (error) {
    toolkit.destroy();
    throw error;
  }
}

function sheetMessage(text) {
  const paragraph = document.createElement("p");
  paragraph.textContent = text;
  ui.sheet.replaceChildren(paragraph);
}

async function showScore(score, prepared, message = "") {
  switchTab(false);
  measureButtons = [];
  const request = ++selection;
  ui.player.hidden = true;
  byId("rail").hidden = true;
  ui.guide.hidden = true;
  ui["chords-label"].hidden = true;
  playhead = undefined;
  player.setScore([], 0);
  engine?.destroy();
  engine = undefined;
  highlightedTime = -1;
  active = [];
  if (pdfUrl) URL.revokeObjectURL(pdfUrl);
  pdfUrl = undefined;
  ui["open-pdf"].hidden = true;
  ui["open-pdf"].removeAttribute("href");
  selected = score.id;
  ui.message.textContent = message;
  ui.title.textContent = score.name;
  ui.format.textContent = !score.file ? "メロディオン" : score.type === "pdf" ? "PDF" : imageTypes[score.type] ? "写真" : "MusicXML";
  ui["piece-detail"].textContent = score.detail ? score.detail + (score.assignment || score.id === "castle" ? "" : " · ハ長調") : "";
  renderLibrary();
  sheetMessage("楽譜を読み込み中…");

  try {
    const data = prepared ?? await readScore(score);
    if (request !== selection) {
      data.toolkit?.destroy();
      return;
    }
    if (imageTypes[score.type]) {
      pdfUrl = URL.createObjectURL(score.file.slice(0, score.file.size, imageTypes[score.type]));
      const image = document.createElement("img");
      image.alt = score.name;
      image.src = pdfUrl;
      ui.sheet.replaceChildren(image);
      return;
    }
    if (score.type === "pdf") {
      pdfUrl = URL.createObjectURL(score.file);
      const frame = document.createElement("iframe");
      frame.title = score.name;
      frame.src = pdfUrl;
      ui.sheet.replaceChildren(frame);
      ui["open-pdf"].href = pdfUrl;
      ui["open-pdf"].hidden = false;
      return;
    }
    byId("practice-section").hidden = !score.assignment;
    measures = data.timemap.filter(entry => entry.measureOn).map(entry => {
      const seconds = entry.tstamp / 1000;
      return data.beats.find(beat => Math.abs(beat - seconds) < 0.001) ?? seconds;
    });
    engine = data.toolkit;
    layoutSource = data.source;
    baseTempo = Math.round(60 / (data.beats[1] || 0.5));
    ui.speed.value = "1";
    player.speed = 1;
    byId("bpm").value = baseTempo;
    byId("tempo-value").value = baseTempo;
    const canon = ["canon", "variation"].includes(score.id);
    byId("backing").hidden = !canon;
    player.backing = canon ? canonBacking(data, score.id === "canon") : [];
    ui.sheet.replaceChildren(...data.pages);
    mountScore(data.timemap, data.duration);
    ui["chords-label"].title = score.assignment ? "練習用の簡易コード" : "楽譜のコード";
    ui["chords-label"].hidden = !score.assignment && !ui.sheet.querySelector(".harm");
    byId("rail").hidden = !data.duration;
    ui.guide.hidden = !data.duration;
    ui.guide.classList.toggle("lesson", score.id === "scale");
    keyboard.flat = null;
    keyboard.draw(53);
    if (keyboardMode && data.duration) requestAnimationFrame(() => playhead?.reveal());
    bounds.start = 0;
    bounds.end = data.duration;
    ui.repeat.checked = false;
    ui.seek.max = data.duration;
    ui.total.textContent = timeLabel(data.duration);
    updateBounds();
    ui.player.hidden = !data.duration;
    player.setScore(data.notes, data.duration, data.beats);
    setupSections();
    if (!data.duration) ui.message.textContent = "この楽譜には再生できる音符がありません。";
  } catch (error) {
    if (request === selection) {
      sheetMessage("楽譜を表示できませんでした。");
      ui.message.textContent = error.message;
    }
  }
}

ui.file.onchange = async () => {
  const file = ui.file.files[0];
  ui.file.value = "";
  if (!file) return;
  const type = file.name.split(".").pop().toLowerCase();
  if (!["musicxml", "xml", "mxl", "pdf", ...Object.keys(imageTypes)].includes(type) || file.size > 15 * 1024 * 1024) {
    ui.message.textContent = "15 MB以下の MusicXML、MXL、PDF、JPEG、PNG、WebP を選んでください。";
    return;
  }
  ui.file.disabled = true;
  ui.message.textContent = "楽譜を確認しています…";
  const score = {
    id: crypto.randomUUID(), name: file.name.replace(/\.[^.]+$/, ""), type, file, added: Date.now()
  };
  let data;
  try {
    data = await readScore(score);
    await saveScore(score);
    scores.push(score);
    await showScore(score, data, "楽譜を追加しました。");
  } catch (error) {
    data?.toolkit?.destroy();
    ui.message.textContent = data ? "ブラウザに楽譜を保存できませんでした。" : error.message;
  } finally {
    ui.file.disabled = false;
  }
};


function mountScore(timemap, duration = player.duration) {
  playhead = new SheetPlayhead(ui.sheet, timemap, duration, byId("practice-section").hidden ? time => time : shuffleTime);
  const buttons = new Map();
  measureButtons = timemap.filter(entry => entry.measureOn).map((entry, index) => {
    const bar = document.getElementById(entry.measureOn);
    if (!bar || !ui.sheet.contains(bar)) return null;
    if (buttons.has(bar)) return buttons.get(bar);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "measure-number";
    button.textContent = index + 1;
    if (!byId("practice-section").hidden) {
      const chord = document.createElement("span");
      chord.className = "guitar";
      chord.textContent = kisekiChords[index];
      button.append(chord);
    }
    button.setAttribute("aria-label", (index + 1) + "小節目から再生");
    button.onclick = () => {
      seekFreely(measures[index]);
      startPlayback();
    };
    buttons.set(bar, button);
    ui.sheet.append(button);
    return button;
  });
  playhead.buttons = buttons;
  requestAnimationFrame(() => {
    if (!playhead) return;
    playhead.layout();
    playhead.update(keyboardMode ? player.position : scorePosition(), false);
    if (player.playing) playhead.reveal();
  });
}

new ResizeObserver(() => {
  if (!playhead || !ui.sheet.clientWidth) return;
  playhead.layout();
  playhead.update(keyboardMode ? player.position : scorePosition(), false);
}).observe(ui.sheet);

async function startPlayback() {
  try {
    if (!player.playing) {
      await player.play();
      keyboard.attacks.clear();
    }
    updatePlayer();
    playhead?.reveal();
  } catch {
    ui.message.textContent = "音声を再生できませんでした。";
  }
}

ui.play.onclick = () => player.playing ? player.pause() : startPlayback();
byId("tone").onchange = event => {
  player.tone = event.target.value;
  if (!player.playing || !player.metronome) player.previewTone();
};
byId("metronome").onclick = event => {
  player.metronome = !player.metronome;
  event.currentTarget.setAttribute("aria-pressed", String(player.metronome));
  byId("sound-state").textContent = player.metronome ? "音 ON" : "音 OFF";
  event.currentTarget.title = player.metronome ? "メトロノームの音をオフ" : "メトロノームの音をオン";
  if (player.playing) player.seek(player.position);
};
byId("ensemble").onchange = event => {
  player.ensemble = event.target.checked;
  if (player.playing) player.seek(player.position);
};
for (const [id, delta] of [["slower", -10], ["faster", 10]]) {
  byId(id).onclick = () => {
    const slider = byId("bpm");
    slider.value = Number(slider.value) + delta;
    slider.dispatchEvent(new Event("input"));
  };
}
byId("bpm").oninput = event => {
  const bpm = Math.min(240, Math.max(30, Math.round(Number(event.target.value) || baseTempo)));
  byId("tempo-value").value = bpm;
  player.speed = bpm / baseTempo;
  ui.speed.value = String(player.speed);
  if (!ui.speed.value) {
    ui.speed.querySelector(".custom")?.remove();
    const option = new Option(Math.round(player.speed * 100) + "%", String(player.speed), false, true);
    option.className = "custom";
    ui.speed.add(option);
    option.selected = true;
  }
  player.seek(player.position);
};
function setMode(enabled) {
  if (keyboardMode === enabled) return;
  keyboardMode = enabled;
  document.body.classList.toggle("keys-mode", enabled);
  byId("keys-mode").setAttribute("aria-pressed", String(enabled));
  byId("score-mode").setAttribute("aria-pressed", String(!enabled));
  byId("bars").parentElement.hidden = enabled;
  byId("bars").onchange();
  requestAnimationFrame(() => {
    if (enabled) document.querySelector(".stage").scrollIntoView({ block: "start" });
    else playhead?.reveal();
  });
}
byId("keys-mode").onclick = () => setMode(true);
byId("score-mode").onclick = () => setMode(false);

byId("bars").onchange = () => {
  if (!engine) return;
  ui.sheet.replaceChildren(...arrange(engine, layoutSource));
  engine.renderToMIDI();
  mountScore(engine.renderToTimemap({ includeMeasures: true, includeRests: true }));
  highlightedTime = -1;
  updatePlayer();
};
section.onchange = () => {
  const option = section.selectedOptions[0];
  bounds.start = Number(option.dataset.start ?? 0);
  bounds.end = Number(option.dataset.end ?? player.duration);
  updateBounds();
  player.seek(bounds.start);
  highlightedTime = -1;
  updatePlayer();
  playhead?.reveal();
};
ui.reset.onclick = () => player.seek(player.getRange()?.start ?? 0);
ui.seek.oninput = () => seekFreely(Number(ui.seek.value));
ui.speed.onchange = () => {
  player.speed = Number(ui.speed.value);
  byId("bpm").value = Math.round(baseTempo * player.speed);
  byId("tempo-value").value = byId("bpm").value;
  player.seek(player.position);
};
ui.chords.onchange = () => ui.sheet.classList.toggle("show-chords", ui.chords.checked);
window.addEventListener("resize", () => {
  if (!playhead || !ui.sheet.clientWidth) return;
  playhead.layout();
  playhead.update(keyboardMode ? player.position : scorePosition(), false);
});
ui.repeat.onchange = () => player.seek(player.position);
ui.start.onclick = () => setBound("start");
ui.end.onclick = () => setBound("end");

function setBound(which) {
  const position = player.position;
  const length = which === "start" ? bounds.end - position : position - bounds.start;
  if (length < 0.1) {
    ui.message.textContent = "開始と終了の間を0.1秒以上空けてください。";
    return;
  }
  section.value = "";
  bounds[which] = position;
  ui.message.textContent = "";
  updateBounds();
  player.seek(position);
}

const savedScores = loadScores().then(items => {
  scores = [...repertoire, ...items.sort((a, b) => a.added - b.added)];
  renderLibrary();
}).catch(() => {
  ui.message.textContent = "このブラウザでは楽譜棚の保存を利用できません。";
});
ui.file.disabled = true;
void Promise.all([savedScores, showScore(sample)]).finally(() => {
  ui.file.disabled = false;
});
