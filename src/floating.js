const dock = document.getElementById("dock");
const desktop = matchMedia("(min-width: 960px)");

function placeDock(right) {
  document.body.classList.toggle("dock-right", right);
  dock.textContent = right ? "← 左に移動" : "右に移動 →";
}

dock.onclick = () => placeDock(!document.body.classList.contains("dock-right"));
desktop.onchange = () => {
  panel.style.left = panel.style.top = panel.style.bottom = "";
};

const panel = document.getElementById("floating");
const grip = document.getElementById("grip");
let drag;

function move(left, top) {
  panel.style.left = Math.max(0, Math.min(innerWidth - panel.offsetWidth, left)) + "px";
  panel.style.top = Math.max(0, Math.min(innerHeight - panel.offsetHeight, top)) + "px";
  panel.style.bottom = "auto";
}

grip.onpointerdown = event => {
  grip.setPointerCapture(event.pointerId);
  drag = { x: event.clientX - panel.offsetLeft, y: event.clientY - panel.offsetTop };
};
grip.onpointermove = event => {
  if (drag) move(event.clientX - drag.x, event.clientY - drag.y);
};
grip.onlostpointercapture = () => { drag = undefined; };
grip.onkeydown = event => {
  const offsets = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] };
  const delta = offsets[event.key];
  if (!delta) return;
  event.preventDefault();
  move(panel.offsetLeft + delta[0], panel.offsetTop + delta[1]);
};
window.addEventListener("resize", () => {
  if (!desktop.matches && panel.style.top && panel.offsetWidth) move(panel.offsetLeft, panel.offsetTop);
});
