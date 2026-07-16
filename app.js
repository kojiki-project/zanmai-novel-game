import { GameEngine, SAVE_VERSION, LEGACY_SAVE_VERSION } from "./engine.js";

const SAVE_KEY = SAVE_VERSION;
const LEGACY_SAVE_KEY = LEGACY_SAVE_VERSION;
const screens = [...document.querySelectorAll(".screen")];
let data;
let game;
let autoTimer = null;

const $ = (selector) => document.querySelector(selector);

function showScreen(id) {
  screens.forEach((screen) => screen.classList.toggle("active", screen.id === id));
}

function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY) || localStorage.getItem(LEGACY_SAVE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function save() {
  localStorage.setItem(SAVE_KEY, game.serialize());
  localStorage.removeItem(LEGACY_SAVE_KEY);
  const indicator = $("#save-indicator");
  indicator.classList.add("show");
  clearTimeout(save._timer);
  save._timer = setTimeout(() => indicator.classList.remove("show"), 650);
}

function setFontScale(value) {
  game.state.settings.fontScale = Number(value);
  document.documentElement.style.setProperty("--font-scale", String(Number(value) / 100));
  $("#font-slider").value = value;
  save();
}

function renderTitle() {
  stopAuto();
  showScreen("title-screen");
  $("#resume-button").classList.toggle("hidden", !loadSave());
  $("#drawer").classList.add("hidden");
}

function routeEndName(endId) {
  return data.endings?.[endId]?.title
    || Object.values(data.trueRoutes || {}).find((route) => route.endId === endId)?.endName
    || endId;
}

function setNoBreakPhrase(node, text, phrase) {
  const index = text.indexOf(phrase);
  if (index < 0) {
    node.textContent = text;
    return;
  }
  const protectedPhrase = document.createElement("span");
  protectedPhrase.className = "no-break";
  protectedPhrase.textContent = phrase;
  node.replaceChildren(text.slice(0, index), protectedPhrase, text.slice(index + phrase.length));
}

function renderResult() {
  stopAuto();
  showScreen("result-screen");
  const resultId = game.state.resultId;
  const ending = data.endings?.[resultId];
  const legacyBad = game.state.mode === "bad";
  const type = ending?.type || (legacyBad ? "bad" : "true");
  const kickers = { true: "終幕", another: "異なる終幕", bad: "選んだ道の終わり" };
  $("#result-kicker").textContent = kickers[type] || "終幕";
  $("#result-title").textContent = ending?.title
    || (legacyBad ? data.badEnds?.[resultId]?.title : routeEndName(resultId))
    || "終幕";
  setNoBreakPhrase(
    $("#result-copy"),
    ending?.endCard || "ここまでの選択が、この結末へつながりました。",
    "捨てた",
  );
  const finalValues = game.endingReason()
    .replace(/^心の軌跡：/, "")
    .replaceAll("｜", "\n");
  const stats = $("#result-stats");
  stats.replaceChildren();
  ["最後の心", ...finalValues.split("\n")].forEach((line, lineIndex) => {
    if (lineIndex) stats.append(document.createElement("br"));
    if (!line.startsWith("関係：")) {
      stats.append(document.createTextNode(line));
      return;
    }
    const relationLine = document.createElement("span");
    relationLine.className = "result-relation-line";
    const relationLabel = document.createElement("span");
    relationLabel.textContent = "関係：";
    relationLine.append(relationLabel);
    line.slice("関係：".length).split("/").forEach((item) => {
      const span = document.createElement("span");
      span.className = "result-stat-item";
      span.textContent = item.trim();
      relationLine.append(span);
    });
    stats.append(relationLine);
  });
  setNoBreakPhrase(
    $("#result-cause"),
    ending?.cause ? `この結末へ来た理由　${ending.cause}` : "",
    "村じゅう",
  );

  const primary = $("#result-primary");
  const secondary = $("#result-secondary");
  secondary.classList.add("hidden");
  if (legacyBad) {
    primary.textContent = "直前の選択へ戻る";
    primary.onclick = () => { game.retryLastChoice(); save(); renderNovel(); };
    secondary.textContent = "タイトルへ戻る";
    secondary.classList.remove("hidden");
    secondary.onclick = renderTitle;
    return;
  }

  primary.textContent = "物語の足跡を見る";
  primary.onclick = () => { game.state.mode = "flowchart"; save(); renderFlowchart(); };
  if (game.state.lastChoice) {
    secondary.textContent = "直前の分かれ道へ戻る";
    secondary.classList.remove("hidden");
    secondary.onclick = () => { game.retryLastChoice(); save(); renderNovel(); };
  }
}

function portraitState(speaker = "") {
  const left = $("#portrait-left");
  const right = $("#portrait-right");
  left.classList.toggle("active", speaker.includes("スサノオ"));
  right.classList.toggle("active", speaker.includes("クシナダ"));
}

function renderChoice(event) {
  const choice = data.choices[event.choiceId];
  $("#choice-owner").textContent = choice.owner ? `${choice.owner}は、どうする。` : "どうする。";
  const wrap = $("#choice-buttons");
  wrap.replaceChildren();
  game.availableOptions(choice.id).forEach((option) => {
    const button = document.createElement("button");
    button.className = "choice-button";
    button.textContent = option.label.replace(/^（本編）|^（異聞）/, "");
    button.addEventListener("click", () => {
      game.choose(choice.id, option.key);
      save();
      render();
    });
    wrap.append(button);
  });
  $("#choice-panel").classList.remove("hidden");
}

function renderNovel() {
  if (game.state.mode !== "novel" && game.state.mode !== "another") return render();
  showScreen("novel-screen");
  $("#drawer").classList.add("hidden");
  const another = game.state.mode === "another";
  const chapter = another ? data.anotherRoutes[game.state.anotherId] : game.currentChapter();
  const event = game.currentEvent();
  if (!event) {
    game.advance();
    save();
    return render();
  }
  $("#chapter-number").textContent = another ? "異聞" : chapter.id;
  $("#chapter-title").textContent = chapter.title;
  const total = another ? chapter.events.length : chapter.events.length;
  $("#scene-progress").style.width = `${Math.min(100, ((game.state.eventIndex + 1) / Math.max(1, total)) * 100)}%`;
  $("#choice-panel").classList.add("hidden");
  const box = $("#dialogue-box");
  box.classList.toggle("stage-mode", event.type === "stage");
  if (event.type === "choice") {
    $("#speaker-name").textContent = "";
    $("#dialogue-text").textContent = "";
    portraitState("");
    renderChoice(event);
    return;
  }
  $("#speaker-name").textContent = event.speaker || (event.type === "stage" ? "場面" : "");
  $("#dialogue-text").textContent = event.text || "";
  portraitState(event.speaker || "");
}

function renderFlowchart() {
  stopAuto();
  showScreen("flowchart-screen");
  const seen = game.state.endingsSeen?.length ? game.state.endingsSeen : game.state.clearedEnds;
  const endingDefs = data.endings || Object.fromEntries(
    Object.values(data.trueRoutes || {}).map((route) => [route.endId, { id: route.endId, title: route.endName, type: "true" }]),
  );
  const total = Object.keys(endingDefs).length || 3;
  $("#ending-progress").textContent = `到達した終幕　${seen.length} / ${total}`;

  const list = $("#flowchart-list");
  list.replaceChildren();
  game.state.visitedChapters.forEach((chapterId) => {
    const chapter = data.chapters[chapterId];
    if (!chapter) return;
    const node = document.createElement("div");
    node.className = "flow-node reached";
    node.textContent = `${chapter.id}　${chapter.title}`;
    list.append(node);
  });

  const endingList = $("#ending-list");
  endingList.replaceChildren();
  Object.values(endingDefs).forEach((ending) => {
    const reached = seen.includes(ending.id);
    const card = document.createElement("div");
    card.className = `ending-node ${ending.type || "true"}${reached ? " reached" : ""}`;
    const kind = { true: "本当の終幕", another: "異なる終幕", bad: "選んだ代償" }[ending.type] || "終幕";
    card.textContent = reached ? `${kind}　${ending.title}` : `${kind}　？？？`;
    endingList.append(card);
  });

  const anotherList = $("#another-list");
  anotherList.replaceChildren();
  const unlocked = game.unlockedAnothers();
  if (!unlocked.length) {
    anotherList.textContent = "まだ開いていません。";
  } else {
    unlocked.forEach((id) => {
      const button = document.createElement("button");
      button.className = "secondary";
      button.textContent = data.anotherRoutes[id].title;
      button.addEventListener("click", () => {
        if (game.launchAnother(id)) { save(); renderNovel(); }
      });
      anotherList.append(button);
    });
  }

  const trail = $("#heart-trail");
  const flags = game.state.flags || {};
  const values = [
    ["まっすぐな心", flags.g_pt || 0],
    ["輪と言葉の心", flags.e_pt || 0],
    ["省みる心", flags.s_pt || 0],
    ["力に頼った回数", flags.force || 0],
    ["人を信じた回数", flags.trust || 0],
    ["背負おうとした回数", flags.duty || 0],
  ];
  trail.replaceChildren(...values.map(([label, value]) => {
    const row = document.createElement("div");
    row.textContent = `${label}　${value}`;
    return row;
  }));

  const checkpointList = $("#checkpoint-list");
  checkpointList.replaceChildren();
  const available = Object.keys(game.state.checkpoints || {});
  if (!available.length) checkpointList.textContent = "まだ戻れる分かれ道はありません。";
  available.forEach((id) => {
    const definition = data.checkpoints?.[id];
    const button = document.createElement("button");
    button.className = "secondary";
    button.textContent = definition?.label || id;
    button.addEventListener("click", () => {
      if (game.jumpToCheckpoint(id)) { save(); renderNovel(); }
    });
    checkpointList.append(button);
  });
}

function renderBacklog() {
  const list = $("#backlog-list");
  list.replaceChildren();
  game.state.history.slice().reverse().forEach((item) => {
    const entry = document.createElement("div");
    entry.className = "backlog-entry";
    const name = document.createElement("b");
    name.textContent = item.speaker || item.chapterId;
    const text = document.createElement("span");
    text.textContent = item.text;
    entry.append(name, text);
    list.append(entry);
  });
  $("#backlog-panel").classList.remove("hidden");
}

function render() {
  if (game.state.mode === "bad" || game.state.mode === "ending") return renderResult();
  if (game.state.mode === "flowchart") return renderFlowchart();
  return renderNovel();
}

function stopAuto() {
  if (autoTimer) clearInterval(autoTimer);
  autoTimer = null;
  $("#auto-button").textContent = "オート：切";
}

function toggleAuto() {
  if (autoTimer) return stopAuto();
  autoTimer = setInterval(() => {
    if (game.state.mode === "novel" && game.currentEvent()?.type !== "choice") {
      game.advance(); save(); render();
    }
  }, game.state.settings.autoDelay);
  $("#auto-button").textContent = "オート：入";
}

async function boot() {
  data = await fetch("data/game_data.json").then((response) => {
    if (!response.ok) throw new Error(`game data: ${response.status}`);
    return response.json();
  });
  game = new GameEngine(data, loadSave());
  document.documentElement.style.setProperty("--font-scale", String(game.state.settings.fontScale / 100));
  $("#font-slider").value = game.state.settings.fontScale;
  renderTitle();

  $("#new-game-button").addEventListener("click", () => {
    game = new GameEngine(data);
    save();
    renderNovel();
  });
  $("#resume-button").addEventListener("click", () => {
    game = new GameEngine(data, loadSave());
    render();
  });
  $("#dialogue-box").addEventListener("click", () => {
    if (game.currentEvent()?.type === "choice") return;
    game.advance(); save(); render();
  });
  $("#auto-button").addEventListener("click", toggleAuto);
  $("#backlog-button").addEventListener("click", renderBacklog);
  $("#flowchart-button").addEventListener("click", () => {
    if (!(game.state.endingsSeen?.length || game.state.clearedEnds.length)) return toast("終幕に到達すると開きます");
    game.state.mode = "flowchart"; save(); renderFlowchart();
  });
  $("#font-slider").addEventListener("input", (event) => setFontScale(event.target.value));
  $("#flow-continue").addEventListener("click", renderTitle);
  document.querySelectorAll('[data-action="menu"]').forEach((button) => button.addEventListener("click", () => $("#drawer").classList.remove("hidden")));
  document.querySelectorAll('[data-action="close-menu"]').forEach((button) => button.addEventListener("click", () => $("#drawer").classList.add("hidden")));
  document.querySelectorAll('[data-action="close-backlog"]').forEach((button) => button.addEventListener("click", () => $("#backlog-panel").classList.add("hidden")));
  document.querySelectorAll('[data-action="title"]').forEach((button) => button.addEventListener("click", renderTitle));
}

function toast(message) {
  const node = $("#toast");
  node.textContent = message;
  node.classList.remove("hidden");
  setTimeout(() => node.classList.add("hidden"), 1600);
}

boot().catch((error) => {
  console.error(error);
  document.body.textContent = "ゲームデータを読み込めませんでした。";
});
