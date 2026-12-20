const fingers = [1, 2, 3, 1, 2, 3, 4, 5, 4, 3, 2, 1, 3, 2, 1];
const names = ["", "親指", "人さし指", "中指", "薬指", "小指"];
const hand = document.getElementById("hand");
const cue = document.getElementById("cue");

export function updateHand(notes, time) {
  const step = Math.max(0, notes.findLastIndex(note => note.time <= time));
  const finger = fingers[step];
  const key = Math.min(step, 14 - step);
  hand.style.left = (4 + key - finger + 1) * 100 / 19 + "%";
  [...hand.children].forEach((digit, index) => {
    digit.classList.toggle("press", index + 1 === finger);
    digit.classList.toggle("tuck", index === 0 && step === 2);
    digit.classList.toggle("over", index === 2 && step === 11);
  });
  let hint = step < 7 ? "高いドまで のぼろう" : "低いドまで おりよう";
  if (step === 2 || step === 3) hint = "親指を中指の下にくぐらせて、ファ";
  if (step === 11 || step === 12) hint = "中指を親指の上からまたいで、ミ";
  if (step === 14) hint = "ドでおしまい！";
  cue.textContent = finger + " " + names[finger] + "　" + hint;
}
