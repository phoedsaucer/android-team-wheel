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
let state = defaultState();
let synced = false;
let busy = false;
let queued = false;
let editorRevision = null;
let resetRevision = null;
let token = "";
try { token = sessionStorage.getItem("wheel-editor-code") || ""; } catch {}
const apiOrigin = window.WHEEL_API_ORIGIN;
const accessDialog = byId("access-dialog");
const preferenceKey = "android-team-wheel:preferences";

let spinning = false;
let editing = [];

let preferences = {};
try { preferences = JSON.parse(localStorage.getItem(preferenceKey) || "null") ||
  JSON.parse(localStorage.getItem(storageKey) || "null")?.preferences || {}; }
catch { byId("storage-warning").hidden = false; }
spinDuration.value = durationOptions.includes(preferences.duration) ? preferences.duration : "3";
musicEnabled.checked = preferences.musicEnabled !== false;
music.volume = 0.55;

function savePreferences() {
  try {
    localStorage.setItem(preferenceKey, JSON.stringify({ duration: spinDuration.value, musicEnabled: musicEnabled.checked }));
    byId("storage-warning").hidden = true;
  } catch { byId("storage-warning").hidden = false; }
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

function setToken(next) {
  token = next;
  try {
    if (token) sessionStorage.setItem("wheel-editor-code", token);
    else sessionStorage.removeItem("wheel-editor-code");
  } catch {}
  byId("manage-access").textContent = token ? "Выйти из режима управления" : "Ввести код команды";
}
function feedback(message) {
  byId("sync-error").textContent = message;
  byId("sync-error").hidden = !message;
}
function apply(next) {
  if (!next || !Object.keys(roles).every(role => Array.isArray(next[role]?.people) && Number.isSafeInteger(next[role]?.revision))) return;
  for (const role in roles) if (next[role].revision >= (state[role].revision ?? -1)) state[role] = next[role];
  synced = true;
}
async function request(payload, code = token) {
  if (!apiOrigin) throw Error("not-configured");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6500);
  try {
    const r = await fetch(new URL("/api/state", apiOrigin), {
      cache: "no-store", signal: ctrl.signal,
      ...(payload ? {method:"POST", headers:{"Content-Type":"application/json",...(code?{"Authorization":"Bearer "+code}:{})}, body:JSON.stringify(payload)} : {}),
    });
    const data = await r.json();
    if (data.state) apply(data.state);
    if (!r.ok) {
      if (r.status===401 && code===token) setToken("");
      throw Error(data.error || "unavailable");
    }
    return data;
  } finally { clearTimeout(timer); }
}
async function refresh() {
  if (queued || document.hidden) return;
  queued = true;
  try {
    await request();
    if (!spinning) render();
  } catch {
    synced = false;
    if (!spinning) render();
  } finally { queued = false; }
}
function explain(error) {
  if (error.message==="conflict") return "Колесо уже обновилось у коллег. Проверьте новый результат и повторите действие, если нужно.";
  if (error.message==="unauthorized") return "Код не подошёл. Введите действующий код команды.";
  return "Не удалось связаться с общим колесом. Обновите страницу перед повтором.";
}
byId("manage-access").addEventListener("click", () => {
  if (token) { setToken(""); render(); return; }
  byId("access-input").value = "";
  byId("access-error").textContent = "";
  accessDialog.showModal();
});
for (const id of ["close-access","cancel-access"])
  byId(id).addEventListener("click",()=>accessDialog.close());
byId("access-form").addEventListener("submit",async e=>{
  e.preventDefault();
  const button=e.currentTarget.querySelector('button[type="submit"]');
  const code=byId("access-input").value.trim();
  button.disabled=true;
  try {
    await request({action:"authorize"},code);
    setToken(code);
    accessDialog.close();
    feedback("");
    await refresh();
  } catch(error) {
    byId("access-error").textContent=explain(error);
  } finally {button.disabled=false;}
});
async function mutate(action, extras, revision) {
  if (busy || !synced || !token) return false;
  busy=true;
  feedback("");
  render();
  try {
    await request({action, role:selectedRole, revision, ...extras});
    return true;
  } catch(error) { feedback(explain(error)); return false; }
  finally { busy=false; render(); }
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
  byId("result-name").textContent = winner ? winner.name : synced ? "Колесо ещё не крутили" : "Результат не загружен";
  const pending = Boolean(data.pending);
  const unavailable = spinning || busy || pending || !synced;
  const readonly = unavailable || !token;
  spin.disabled = unavailable || !active.length;
  byId("spin-label").textContent = spinning ? "Колесо крутится…" : busy ? "Проверяем…" : pending ? "У команды идёт розыгрыш…" : active.length ? "Крутить колесо" : "Нет участников на колесе";
  byId("edit").disabled = readonly;
  byId("reset").disabled = readonly || !parked.length;
  spinDuration.disabled = spinning || busy;
  byId("sync-status").textContent = !synced ? "Нет связи с общим колесом. Повторяем подключение…" :
    token ? "Общее колесо · управление включено" : "Общее колесо · вращение без кода";
  drawWheel(active, 0);
}

function selectRole(tab) {
  if (busy || spinning || tab.getAttribute("aria-selected") === "true") return;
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

spin.addEventListener("click", async () => {
  const role=selectedRole, data=state[role];
  const active=data.people.filter(person=>!person.parked);
  if (spinning || busy || !synced || !active.length || data.pending) return;
  const seconds=Number(spinDuration.value);
  const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
  busy=true;
  feedback("");
  render();
  // Start audio in the click gesture; stop immediately if the draw is rejected.
  musicWarning.hidden=true;
  if (musicEnabled.checked) {
    music.currentTime=0;
    music.play().catch(error=>{
      if(error.name!=="AbortError"&&(spinning||busy)&&musicEnabled.checked)musicWarning.hidden=false;
    });
  }
  let frame;
  try {
    const {draw}=await request({action:"spin",role,seconds,revision:data.revision},"");
    if(!draw||!active[draw.index])throw Error("unavailable");
    spinning=true;
    const target=(3+Math.floor(seconds/2)-draw.index/active.length)*turn;
    const start=performance.now(), duration=Math.max(300,draw.until-draw.serverTime);
    byId("spin-label").textContent="Колесо крутится…";
    function step(now){
      const progress=Math.min(1,(now-start)/duration);
      drawWheel(active,target*(1-(1-progress)**4));
      if(progress<1)frame=requestAnimationFrame(step);
    }
    if(!reduced)frame=requestAnimationFrame(step);
    await new Promise(resolve=>setTimeout(resolve,duration));
    cancelAnimationFrame(frame);
    music.pause();
    drawWheel(active,target);
    if(!reduced)await new Promise(resolve=>setTimeout(resolve,300));
    await request();
  } catch(error) { feedback(explain(error)); }
  finally { cancelAnimationFrame(frame); music.pause(); spinning=false; busy=false; render(); void refresh(); }
});

byId("reset").addEventListener("click", () => {
  resetRevision=state[selectedRole].revision;
  resetDialog.showModal();
});
resetDialog.addEventListener("close", async () => {
  if (resetDialog.returnValue !== "reset") return;
  resetDialog.returnValue = "";
  if(await mutate("reset",{},resetRevision))spin.focus();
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
  editorRevision = state[selectedRole].revision;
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
byId("edit-form").addEventListener("submit", async event => {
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
  const button=event.currentTarget.querySelector('button[type="submit"]');
  button.disabled=true;
  try {
    const people=editing.map((person,index)=>({...person,name:names[index]}));
    if(await mutate("edit",{people},editorRevision))editor.close();
    else byId("edit-error").textContent="Список не сохранён. Закройте окно, обновите список и попробуйте снова.";
  } finally {button.disabled=false;}
});

setToken(token);
render();
void refresh();
setInterval(refresh,4000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)void refresh();});
window.addEventListener("online",refresh);
