const SAVE_VERSION = "zanmai.full.v2";
const LEGACY_SAVE_VERSION = "zanmai.full.v1";

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function unique(values) {
  return [...new Set(values || [])];
}

function progressSnapshot(state) {
  return clone({
    mode: "novel",
    currentChapter: state.currentChapter,
    eventIndex: state.eventIndex,
    flags: state.flags,
    route: state.route,
    routeFixedAt: state.routeFixedAt,
    resultId: null,
    anotherId: null,
    choicesLog: state.choicesLog,
    choiceHistory: state.choiceHistory,
    kokoroLog: state.kokoroLog,
    visitedChapters: state.visitedChapters,
    readEvents: state.readEvents,
    history: state.history,
    resolvedBy: state.resolvedBy,
    pendingEvent: state.pendingEvent,
    lastChoice: null,
  });
}

function captureCheckpoint(data, state, checkpointId = null) {
  const chapter = data.chapters?.[state.currentChapter];
  const id = checkpointId || chapter?.checkpoint;
  if (!id || state.checkpoints?.[id]) return;
  state.checkpoints[id] = progressSnapshot(state);
}

export function createInitialState(data) {
  const state = {
    version: SAVE_VERSION,
    mode: "novel",
    currentChapter: data.entry.startChapter,
    eventIndex: 0,
    flags: { g_pt: 0, e_pt: 0, s_pt: 0 },
    route: "none",
    routeFixedAt: null,
    resultId: null,
    anotherId: null,
    endingsSeen: [],
    clearedEnds: [],
    badsSeen: [],
    anothersSeen: [],
    visitedChapters: [data.entry.startChapter],
    choicesLog: {},
    choiceHistory: [],
    kokoroLog: [],
    readEvents: {},
    history: [],
    resolvedBy: [],
    pendingEvent: null,
    checkpoints: {},
    lastChoice: null,
    settings: { fontScale: 100, autoDelay: 2600, skipRead: false },
  };
  captureCheckpoint(data, state);
  return state;
}

function migrateLegacyState(data, supplied) {
  if (!supplied || supplied.version !== LEGACY_SAVE_VERSION) return null;
  const base = createInitialState(data);
  const migrated = { ...base, ...clone(supplied), version: SAVE_VERSION };
  const validEndings = new Set(Object.keys(data.endings || {}));
  const validByType = (ids, type) => unique(ids).filter((id) => validEndings.has(id) && data.endings[id]?.type === type);

  migrated.clearedEnds = validByType(supplied.clearedEnds || [], "true");
  migrated.badsSeen = validByType(supplied.badsSeen || [], "bad");
  migrated.anothersSeen = validByType(supplied.anothersSeen || [], "another");
  migrated.endingsSeen = unique([...migrated.clearedEnds, ...migrated.badsSeen, ...migrated.anothersSeen]);

  migrated.choicesLog = Object.fromEntries(
    Object.entries(supplied.choicesLog || {}).filter(([id, key]) =>
      data.choices?.[id]?.options?.some((option) => option.key === key)),
  );
  migrated.choiceHistory = Object.entries(migrated.choicesLog).map(([id, key]) => ({ id, key }));
  migrated.kokoroLog = [];
  migrated.checkpoints = {};
  migrated.lastChoice = null;
  migrated.pendingEvent = null;
  migrated.currentChapter = data.chapters?.[supplied.currentChapter]
    ? supplied.currentChapter
    : data.entry.startChapter;
  migrated.visitedChapters = unique((supplied.visitedChapters || [])
    .filter((id) => Boolean(data.chapters?.[id]))
    .concat(migrated.currentChapter));
  migrated.eventIndex = 0;
  migrated.resultId = null;
  migrated.anotherId = null;

  if (supplied.mode === "ending" && validEndings.has(supplied.resultId)) {
    migrated.mode = "ending";
    migrated.resultId = supplied.resultId;
  } else if (supplied.mode === "another" && data.anotherRoutes?.[supplied.anotherId]) {
    migrated.mode = "another";
    migrated.anotherId = supplied.anotherId;
  } else if (["ending", "another", "flowchart"].includes(supplied.mode) && migrated.endingsSeen.length) {
    migrated.mode = "flowchart";
  } else {
    migrated.mode = "novel";
  }

  migrated.flags = { ...base.flags, ...(supplied.flags || {}) };
  migrated.settings = { ...base.settings, ...(supplied.settings || {}) };
  captureCheckpoint(data, migrated);
  return migrated;
}

function normalizeState(data, supplied) {
  const base = createInitialState(data);
  const migrated = migrateLegacyState(data, supplied);
  const source = migrated || supplied;
  if (!source || source.version !== SAVE_VERSION) return base;
  const state = { ...base, ...clone(source) };
  state.flags = { ...base.flags, ...(source.flags || {}) };
  state.settings = { ...base.settings, ...(source.settings || {}) };
  state.choicesLog = { ...(source.choicesLog || {}) };
  state.checkpoints = { ...(source.checkpoints || {}) };
  for (const key of [
    "endingsSeen", "clearedEnds", "badsSeen", "anothersSeen", "visitedChapters",
    "choiceHistory", "kokoroLog", "history", "resolvedBy",
  ]) {
    if (!Array.isArray(state[key])) state[key] = [];
  }
  if (!data.chapters[state.currentChapter] && state.mode !== "another") return base;
  return state;
}

function compare(actual, condition) {
  if (Object.prototype.hasOwnProperty.call(condition, "eq")) return actual === condition.eq;
  if (Object.prototype.hasOwnProperty.call(condition, "ne")) return actual !== condition.ne;
  if (Object.prototype.hasOwnProperty.call(condition, "gte")) return Number(actual || 0) >= Number(condition.gte);
  if (Object.prototype.hasOwnProperty.call(condition, "lte")) return Number(actual || 0) <= Number(condition.lte);
  if (Object.prototype.hasOwnProperty.call(condition, "gt")) return Number(actual || 0) > Number(condition.gt);
  if (Object.prototype.hasOwnProperty.call(condition, "lt")) return Number(actual || 0) < Number(condition.lt);
  if (Object.prototype.hasOwnProperty.call(condition, "gtFlag")) return Number(actual || 0) > Number(condition._stateFlags?.[condition.gtFlag] || 0);
  if (Object.prototype.hasOwnProperty.call(condition, "gteFlag")) return Number(actual || 0) >= Number(condition._stateFlags?.[condition.gteFlag] || 0);
  if (Object.prototype.hasOwnProperty.call(condition, "eqFlag")) return actual === condition._stateFlags?.[condition.eqFlag];
  if (Object.prototype.hasOwnProperty.call(condition, "in")) return condition.in.includes(actual);
  if (Object.prototype.hasOwnProperty.call(condition, "includes")) return Array.isArray(actual) && actual.includes(condition.includes);
  if (condition.truthy === true) return Boolean(actual);
  if (condition.falsy === true) return !actual;
  return Boolean(actual);
}

export function evaluateCondition(condition, state) {
  if (!condition || Object.keys(condition).length === 0) return true;
  if (Array.isArray(condition.all)) return condition.all.every((item) => evaluateCondition(item, state));
  if (Array.isArray(condition.any)) return condition.any.some((item) => evaluateCondition(item, state));
  if (condition.not) return !evaluateCondition(condition.not, state);
  if (condition.flag) return compare(state.flags?.[condition.flag], { ...condition, _stateFlags: state.flags || {} });
  if (condition.choice) return compare(state.choicesLog?.[condition.choice], condition);
  if (condition.route) return compare(state.route, { ...condition, eq: condition.eq ?? condition.route });
  if (condition.endingSeen) return state.endingsSeen.includes(condition.endingSeen);
  return false;
}

function applyEffects(state, effects = {}) {
  for (const [key, amount] of Object.entries(effects.add || {})) {
    state.flags[key] = Number(state.flags[key] || 0) + Number(amount);
  }
  for (const [key, value] of Object.entries(effects.set || {})) state.flags[key] = value;
  for (const key of effects.unset || []) delete state.flags[key];
  for (const key of effects.toggle || []) state.flags[key] = !state.flags[key];
}

function mergeGlobalProgress(restored, current) {
  restored.version = SAVE_VERSION;
  restored.endingsSeen = unique([...(restored.endingsSeen || []), ...(current.endingsSeen || [])]);
  restored.clearedEnds = unique([...(restored.clearedEnds || []), ...(current.clearedEnds || [])]);
  restored.badsSeen = unique([...(restored.badsSeen || []), ...(current.badsSeen || [])]);
  restored.anothersSeen = unique([...(restored.anothersSeen || []), ...(current.anothersSeen || [])]);
  restored.checkpoints = { ...(current.checkpoints || {}), ...(restored.checkpoints || {}) };
  restored.settings = { ...(restored.settings || {}), ...(current.settings || {}) };
  return restored;
}

export class GameEngine {
  constructor(data, suppliedState = null) {
    this.data = data;
    this.state = normalizeState(data, suppliedState);
    if (!this.state.visitedChapters.includes(this.state.currentChapter)) {
      this.state.visitedChapters.push(this.state.currentChapter);
    }
    captureCheckpoint(this.data, this.state);
  }

  currentChapter() {
    return this.data.chapters[this.state.currentChapter] || null;
  }

  currentEvent() {
    if (this.state.pendingEvent) return this.state.pendingEvent;
    if (this.state.mode === "another") {
      const route = this.data.anotherRoutes?.[this.state.anotherId];
      return route?.events[this.state.eventIndex] || null;
    }
    if (this.state.mode !== "novel") return null;
    return this.currentChapter()?.events[this.state.eventIndex] || null;
  }

  availableOptions(choiceId) {
    const choice = this.data.choices?.[choiceId];
    if (!choice) throw new Error(`Unknown choice: ${choiceId}`);
    return choice.options.filter((option) => !option.visibleWhen || evaluateCondition(option.visibleWhen, this.state));
  }

  enterChapter(chapterId) {
    const chapter = this.data.chapters[chapterId];
    if (!chapter) throw new Error(`Unknown chapter: ${chapterId}`);
    this.state.mode = "novel";
    this.state.currentChapter = chapterId;
    if (!this.state.visitedChapters.includes(chapterId)) this.state.visitedChapters.push(chapterId);
    this.state.eventIndex = 0;
    this.state.resultId = null;
    this.state.anotherId = null;
    if (chapter.routeFix) {
      this.state.route = chapter.routeFix;
      this.state.routeFixedAt = chapterId;
    }
    captureCheckpoint(this.data, this.state);
  }

  markRead(event) {
    const chapterId = this.state.currentChapter;
    const key = `${chapterId}:${this.state.eventIndex}`;
    this.state.readEvents[key] = true;
    if (["dialogue", "line", "stage"].includes(event.type)) {
      this.state.history.push({ chapterId, speaker: event.speaker || "", text: event.text });
      if (this.state.history.length > 300) this.state.history.shift();
    }
  }

  advance() {
    if (this.state.pendingEvent) {
      this.markRead(this.state.pendingEvent);
      this.state.pendingEvent = null;
      return;
    }
    if (this.state.mode === "another") {
      const route = this.data.anotherRoutes?.[this.state.anotherId];
      if (!route) throw new Error(`Unknown another route: ${this.state.anotherId}`);
      this.state.eventIndex += 1;
      if (this.state.eventIndex >= route.events.length) {
        if (!this.state.anothersSeen.includes(route.id)) this.state.anothersSeen.push(route.id);
        this.state.mode = "flowchart";
        this.state.anotherId = null;
        this.state.eventIndex = 0;
      }
      return;
    }
    if (this.state.mode !== "novel") return;
    const event = this.currentEvent();
    if (!event) {
      const chapter = this.currentChapter();
      if (chapter && this.state.eventIndex >= chapter.events.length) this.finishChapter(chapter);
      return;
    }
    if (event.type === "choice") return;
    this.markRead(event);
    this.state.eventIndex += 1;
    const chapter = this.currentChapter();
    if (this.state.eventIndex >= chapter.events.length) this.finishChapter(chapter);
  }

  finishEnding(endId) {
    const ending = this.data.endings?.[endId];
    this.state.mode = ending?.type === "bad" ? "ending" : "ending";
    this.state.resultId = endId;
    if (!this.state.endingsSeen.includes(endId)) this.state.endingsSeen.push(endId);
    if (!ending || ending.type === "true") {
      if (!this.state.clearedEnds.includes(endId)) this.state.clearedEnds.push(endId);
    } else if (ending.type === "bad") {
      if (!this.state.badsSeen.includes(endId)) this.state.badsSeen.push(endId);
    } else if (ending.type === "another") {
      if (!this.state.anothersSeen.includes(endId)) this.state.anothersSeen.push(endId);
    }
  }

  applyTarget(target, context = {}) {
    const normalized = target || "continue";
    if (normalized === "continue") {
      if (context.fromChoice) {
        this.state.eventIndex += 1;
        const chapter = this.currentChapter();
        if (chapter && this.state.eventIndex >= chapter.events.length) this.finishChapter(chapter);
      }
      return;
    }
    if (typeof normalized === "object" && normalized.resolve) {
      this.resolve(normalized.resolve, context);
      return;
    }
    if (typeof normalized !== "string") throw new Error(`Invalid target: ${JSON.stringify(normalized)}`);
    if (this.data.endings?.[normalized]) {
      this.finishEnding(normalized);
      return;
    }
    if (normalized.startsWith("END-")) {
      this.finishEnding(normalized);
      return;
    }
    if (this.data.chapters[normalized]) {
      this.enterChapter(normalized);
      return;
    }
    // v0.2 compatibility. v0.3 routes must enter real chapters instead.
    if (normalized.startsWith("BE-") && this.data.badEnds?.[normalized]) {
      this.state.mode = "bad";
      this.state.resultId = normalized;
      if (!this.state.badsSeen.includes(normalized)) this.state.badsSeen.push(normalized);
      if (!this.state.endingsSeen.includes(normalized)) this.state.endingsSeen.push(normalized);
      return;
    }
    if (normalized.startsWith("AN-") && this.data.anotherRoutes?.[normalized]) {
      this.launchAnother(normalized, true);
      return;
    }
    throw new Error(`Unknown target: ${normalized}`);
  }

  resolve(resolverId, context = {}) {
    const resolver = this.data.resolvers?.[resolverId];
    if (!resolver) throw new Error(`Unknown resolver: ${resolverId}`);
    const rules = (resolver.rules || [])
      .map((rule, index) => ({ ...rule, _index: index }))
      .sort((a, b) => Number(b.priority || 0) - Number(a.priority || 0) || a._index - b._index);
    const matched = rules.find((rule) => evaluateCondition(rule.when || {}, this.state));
    const decision = matched || resolver.default;
    if (!decision) throw new Error(`Resolver ${resolverId} has no matching rule or default`);
    if (decision.effects) applyEffects(this.state, decision.effects);
    if (decision.routeSet) {
      this.state.route = decision.routeSet;
      this.state.routeFixedAt = context.choiceId || this.state.currentChapter;
    }
    this.state.resolvedBy.push({ resolver: resolverId, rule: decision.id || "default", target: decision.target });
    this.applyTarget(decision.target || "continue", context);
  }

  finishChapter(chapter) {
    if (chapter.routeFix) {
      this.state.route = chapter.routeFix;
      this.state.routeFixedAt = chapter.id;
    }
    const target = chapter.next;
    if (!target) {
      this.state.mode = "flowchart";
      return;
    }
    this.applyTarget(target, { fromChoice: false, chapterId: chapter.id });
  }

  choose(choiceId, optionKey) {
    const event = this.currentEvent();
    if (!event || event.type !== "choice" || event.choiceId !== choiceId) {
      throw new Error(`Choice ${choiceId} is not active`);
    }
    const choice = this.data.choices[choiceId];
    const option = this.availableOptions(choiceId).find((item) => item.key === optionKey);
    if (!option) throw new Error(`Unknown or unavailable option ${choiceId}:${optionKey}`);

    this.state.lastChoice = { snapshot: progressSnapshot(this.state) };
    this.state.choicesLog[choiceId] = optionKey;
    this.state.choiceHistory.push({ id: choiceId, key: optionKey, chapter: this.state.currentChapter });
    if (choice.type === "kokoro") this.state.kokoroLog.push({ id: choiceId, key: optionKey });

    if (option.effects) applyEffects(this.state, option.effects);
    if (option.flag) this.state.flags[option.flag] = Number(this.state.flags[option.flag] || 0) + 1;
    if (option.routeSet) {
      this.state.route = option.routeSet;
      this.state.routeFixedAt = choice.chapter;
    } else if (option.routeHint) {
      this.state.route = option.routeHint;
    }

    if (option.resolve) {
      this.resolve(option.resolve, { fromChoice: true, choiceId });
      return;
    }
    this.applyTarget(option.target || "continue", { fromChoice: true, choiceId });
    if ((option.target || "continue") === "continue" && option.feedback && this.state.mode === "novel") {
      this.state.pendingEvent = { type: "line", text: option.feedback, gameText: true };
    }
  }

  retryLastChoice() {
    const last = this.state.lastChoice;
    if (!last) return false;
    if (last.snapshot) {
      const restored = { ...createInitialState(this.data), ...clone(last.snapshot) };
      this.state = mergeGlobalProgress(restored, this.state);
      return true;
    }
    // Legacy in-memory state compatibility.
    this.state.mode = "novel";
    this.state.currentChapter = last.chapter;
    this.state.eventIndex = last.eventIndex;
    this.state.route = last.route;
    this.state.resultId = null;
    return true;
  }

  unlockedAnothers() {
    return Object.values(this.data.anotherRoutes || {})
      .filter((route) => {
        if (route.unlock === "any_true_cleared") return this.state.clearedEnds.length > 0;
        if (route.unlock === "shin_true_cleared") return this.state.clearedEnds.includes("END-S");
        if (route.unlock && typeof route.unlock === "object") {
          return this.state.choicesLog[route.unlock.choice] === route.unlock.key;
        }
        return false;
      })
      .map((route) => route.id);
  }

  launchAnother(routeId, fromChoice = false) {
    if (!fromChoice && !this.unlockedAnothers().includes(routeId)) return false;
    if (!this.data.anotherRoutes?.[routeId]) throw new Error(`Unknown another route: ${routeId}`);
    this.state.mode = "another";
    this.state.anotherId = routeId;
    this.state.resultId = null;
    this.state.eventIndex = 0;
    return true;
  }

  jumpToCheckpoint(checkpointId) {
    const snapshot = this.state.checkpoints?.[checkpointId];
    if (!snapshot) return false;
    const restored = { ...createInitialState(this.data), ...clone(snapshot) };
    this.state = mergeGlobalProgress(restored, this.state);
    return true;
  }

  jumpToChoice(chapterId, choiceId) {
    if (!this.state.clearedEnds.length && !this.state.endingsSeen.length) return false;
    const chapter = this.data.chapters[chapterId];
    if (!chapter) throw new Error(`Unknown chapter: ${chapterId}`);
    const eventIndex = chapter.events.findIndex((event) => event.type === "choice" && event.choiceId === choiceId);
    if (eventIndex < 0) throw new Error(`Choice ${choiceId} is not in ${chapterId}`);
    this.state.mode = "novel";
    this.state.currentChapter = chapterId;
    this.state.eventIndex = eventIndex;
    this.state.route = "none";
    this.state.routeFixedAt = null;
    this.state.resultId = null;
    this.state.lastChoice = null;
    if (!this.state.visitedChapters.includes(chapterId)) this.state.visitedChapters.push(chapterId);
    return true;
  }

  endingReason() {
    const flags = this.state.flags || {};
    const value = (name) => Number(flags[name] || 0);
    return [
      `ルート値：原作 ${value("g_pt")} / 演劇 ${value("e_pt")} / シン ${value("s_pt")}`,
      `性根：力 ${value("force")} / 絆 ${value("bond")} / 守り ${value("protect")} / 信頼 ${value("trust")} / 責任 ${value("duty")}`,
      `関係：クシナダ ${value("rel_kushinada")} / ヒスイ ${value("rel_hisui")} / シュサ ${value("rel_shusa")} / クスヒ ${value("rel_kusuhi")} / 村 ${value("rel_village")}`,
    ].join("｜");
  }

  serialize() {
    return JSON.stringify(this.state);
  }
}

export { SAVE_VERSION, LEGACY_SAVE_VERSION };
