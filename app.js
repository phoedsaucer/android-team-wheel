"use strict";

const roles = {
  daily: { title: "Ведущий дейлика на неделю", result: "Ведущий дейлика на неделю" },
  retro: { title: "Ведущий ближайшего ретро", result: "Ведущий ретро" },
  metrics: { title: "Разборщик метрик", result: "Разборщик метрик" },
};
const initialNames = ["Данил", "Арсений", "Василиса", "Леша Ш", "Леша Б", "Саша", "Савва", "Дима", "Кирилл"];
const colors = ["#d18eac", "#f3b799", "#f5d187", "#b9c7a4", "#9ebbcf", "#a99bc9", "#d9afd2", "#eab0a6", "#e9c08f"];
const storageKey = "android-team-wheel:v1";
const byId = id => document.getElementById(id);
const tabs = [...document.querySelectorAll('[role="tab"]')];
const editor = byId("editor");
const editorRows = byId("editor-rows");
const resetDialog = byId("reset-dialog");
const spin = byId("spin");
const spinDuration = byId("spin-duration");
const musicEnabled = byId("music-enabled");
const music = byId("spin-music");
const musicWarning = byId("music-warning");
const durationOptions = [...spinDuration.options].map(option => option.value);
const canvas = document.querySelector("canvas");
const ctx = canvas.getContext("2d");
const turn = 2 * Math.PI;
const topAngle = -Math.PI / 2;

let selectedRole = "daily";
let state = readState();
let spinning = false;
let editing = [];

const preferences = state.preferences ?? {};
spinDuration.value = durationOptions.includes(preferences.duration) ? preferences.duration : "3";
musicEnabled.checked = preferences.musicEnabled !== false;
music.volume = 0.55;

function savePreferences() {
  state.preferences = { duration: spinDuration.value, musicEnabled: musicEnabled.checked };
  saveState();
}
spinDuration.addEventListener("change", savePreferences);
musicEnabled.addEventListener("change", () => {
  music.muted = !musicEnabled.checked;
  if (!musicEnabled.checked) musicWarning.hidden = true;
  savePreferences();
});

function defaultState() {
  return Object.fromEntries(Object.keys(roles).map(role => [
    role, { people: initialNames.map((name, index) => ({ id: String(index), name, parked: false })), winner: null },
  ]));
}

function readState() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved && Object.keys(roles).every(role => Array.isArray(saved[role]?.people))) return saved;
  } catch {
    byId("storage-warning").hidden = false;
  }
  return defaultState();
}

function saveState() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
    byId("storage-warning").hidden = true;
  } catch {
    byId("storage-warning").hidden = false;
  }
}

function drawWheel(active, angle) {
  ctx.clearRect(0, 0, 1000, 1000);
  ctx.save();
  ctx.translate(500, 500);
  if (!active.length) {
    ctx.fillStyle = "#e8dce9";
    ctx.beginPath();
    ctx.arc(0, 0, 500, 0, turn);
    ctx.fill();
    ctx.restore();
    return;
  }
  const size = turn / active.length;
  active.forEach(({ name }, index) => {
    const middle = topAngle + angle + index * size;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 501, middle - size / 2, middle + size / 2);
    ctx.closePath();
    ctx.fillStyle = colors[index % colors.length];
    ctx.fill();
    if (active.length > 1) {
      ctx.strokeStyle = "#fff8f4";
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    ctx.save();
    ctx.rotate(middle);
    ctx.translate(305, 0);
    if (Math.cos(middle) < -0.01) ctx.rotate(Math.PI);
    const fontSize = Math.min(52, Math.max(17, 910 / active.length));
    ctx.font = `750 ${fontSize}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#261b2c";
    const label = name.length > 17 ? name.slice(0, 16) + "…" : name;
    ctx.fillText(label, 0, 0, 303);
    ctx.restore();
  });
  ctx.restore();
}

function renderNames(container, people, emptyText, showColors) {
  container.replaceChildren();
  if (!people.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = emptyText;
    container.append(empty);
    return;
  }
  people.forEach(({ name }, index) => {
    const chip = document.createElement("span");
    chip.className = "chip";
    if (showColors) {
      const dot = document.createElement("span");
      dot.className = "dot";
      dot.style.background = colors[index % colors.length];
      chip.append(dot);
    }
    chip.append(name);
    container.append(chip);
  });
}

function render() {
  const data = state[selectedRole];
  const active = data.people.filter(person => !person.parked);
  const parked = data.people.filter(person => person.parked);
  const winner = parked.find(person => person.id === data.winner);

  byId("role-title").textContent = roles[selectedRole].title;
  byId("active-count").textContent = active.length;
  byId("parked-count").textContent = parked.length;
  renderNames(byId("active"), active, "На колесе никого нет.", true);
  renderNames(byId("parked"), parked, "Пока никого.", false);
  byId("result-label").textContent = winner ? roles[selectedRole].result : "Последний выбор";
  byId("result-name").textContent = winner ? winner.name : "Колесо ещё не крутили";
  spin.disabled = spinning || !active.length;
  byId("spin-label").textContent = spinning ? "Колесо крутится…" : active.length ? "Крутить колесо" : "Нет участников на колесе";
  byId("edit").disabled = spinning;
  byId("reset").disabled = spinning || !parked.length;
  spinDuration.disabled = spinning;
  drawWheel(active, 0);
}

function selectRole(tab) {
  if (spinning || tab.getAttribute("aria-selected") === "true") return;
  selectedRole = tab.id.replace("tab-", "");
  for (const item of tabs) {
    item.setAttribute("aria-selected", String(item === tab));
    item.tabIndex = item === tab ? 0 : -1;
  }
  byId("role-panel").setAttribute("aria-labelledby", tab.id);
  render();
}

for (const tab of tabs) {
  tab.addEventListener("click", () => selectRole(tab));
  tab.addEventListener("keydown", event => {
    if (spinning) return;
    const index = tabs.indexOf(tab);
    const targets = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    };
    if (!(event.key in targets)) return;
    event.preventDefault();
    const target = tabs[targets[event.key]];
    selectRole(target);
    target.focus();
  });
}

spin.addEventListener("click", () => {
  const data = state[selectedRole];
  const active = data.people.filter(person => !person.parked);
  if (spinning || !active.length) return;

  const index = Math.floor(Math.random() * active.length);
  const person = active[index];
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const seconds = Number(spinDuration.value);
  const duration = seconds * 1000;
  const target = (3 + Math.floor(seconds / 2) - index / active.length) * turn;
  const start = performance.now();
  spinning = true;
  render();

  musicWarning.hidden = true;
  if (musicEnabled.checked) {
    music.currentTime = 0;
    music.play().catch(error => {
      if (error.name !== "AbortError" && spinning && musicEnabled.checked) musicWarning.hidden = false;
    });
  }

  let frame;
  function step(now) {
    const progress = Math.min(1, (now - start) / duration);
    drawWheel(active, target * (1 - (1 - progress) ** 4));
    if (progress < 1) frame = requestAnimationFrame(step);
  }
  if (!reducedMotion) frame = requestAnimationFrame(step);

  setTimeout(() => {
    cancelAnimationFrame(frame);
    music.pause();
    drawWheel(active, target);
    setTimeout(() => {
      person.parked = true;
      data.winner = person.id;
      spinning = false;
      saveState();
      render();
      (spin.disabled ? byId("reset") : spin).focus();
    }, reducedMotion ? 0 : 430);
  }, duration);
});

byId("reset").addEventListener("click", () => resetDialog.showModal());
resetDialog.addEventListener("close", () => {
  if (resetDialog.returnValue !== "reset") return;
  resetDialog.returnValue = "";
  const data = state[selectedRole];
  data.people.forEach(person => { person.parked = false; });
  data.winner = null;
  saveState();
  render();
  spin.focus();
});

function addEditorRow(person) {
  const row = document.createElement("div");
  row.className = "editor-row";
  const input = document.createElement("input");
  input.value = person.name;
  input.maxLength = 45;
  input.required = true;
  input.placeholder = "Имя";
  input.setAttribute("aria-label", "Имя участника");
  input.addEventListener("input", () => { person.name = input.value; });

  const select = document.createElement("select");
  select.setAttribute("aria-label", "Где участвует");
  select.add(new Option("На колесе", "active"));
  select.add(new Option("На парковке", "parked"));
  select.value = person.parked ? "parked" : "active";
  select.addEventListener("change", () => { person.parked = select.value === "parked"; });

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "icon-button";
  remove.textContent = "×";
  remove.setAttribute("aria-label", "Удалить участника");
  remove.addEventListener("click", () => {
    editing = editing.filter(item => item !== person);
    const next = row.nextElementSibling ?? row.previousElementSibling;
    row.remove();
    (next?.querySelector("input") ?? byId("add")).focus();
  });
  row.append(input, select, remove);
  editorRows.append(row);
  return input;
}

byId("edit").addEventListener("click", () => {
  editing = state[selectedRole].people.map(person => ({ ...person }));
  byId("editor-role").textContent = roles[selectedRole].title;
  byId("edit-error").textContent = "";
  editorRows.replaceChildren();
  editing.forEach(addEditorRow);
  editor.showModal();
});
byId("add").addEventListener("click", () => {
  const person = { id: crypto.randomUUID(), name: "", parked: false };
  editing.push(person);
  addEditorRow(person).focus();
});
byId("close-editor").addEventListener("click", () => editor.close());
byId("cancel-edit").addEventListener("click", () => editor.close());
byId("edit-form").addEventListener("submit", event => {
  event.preventDefault();
  const names = editing.map(person => person.name.trim());
  if (names.some(name => !name)) {
    byId("edit-error").textContent = "Введите имя для каждого участника.";
    return;
  }
  if (new Set(names.map(name => name.toLocaleLowerCase("ru"))).size !== names.length) {
    byId("edit-error").textContent = "У участников должны быть разные имена.";
    return;
  }
  const data = state[selectedRole];
  data.people = editing.map((person, index) => ({ ...person, name: names[index] }));
  if (!data.people.some(person => person.parked && person.id === data.winner)) data.winner = null;
  saveState();
  editor.close();
  render();
});

render();
