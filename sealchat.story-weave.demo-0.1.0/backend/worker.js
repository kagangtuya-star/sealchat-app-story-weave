"use strict";
(() => {
  // backend/domain.ts
  var STORAGE_KEY = "story-weave.board.v1";
  var MAX_DOCUMENT_BYTES = 48 * 1024;
  var MAX_NODES = 24;
  var MAX_EDGES = 48;
  var MAX_RECEIPTS = 32;
  var MAX_EFFECTS = 32;
  function fail(code, message) {
    const error = new Error(message);
    error.code = code;
    throw error;
  }
  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }
  function utf8Bytes(value) {
    let bytes = 0;
    for (let i = 0; i < value.length; i++) {
      const code = value.charCodeAt(i);
      if (code < 128) bytes++;
      else if (code < 2048) bytes += 2;
      else if (code >= 55296 && code <= 56319 && i + 1 < value.length && value.charCodeAt(i + 1) >= 56320 && value.charCodeAt(i + 1) <= 57343) {
        bytes += 4;
        i++;
      } else bytes += 3;
    }
    return bytes;
  }
  function node(id2, type, title, x, y, value, segments, tone, description, hidden = false) {
    return { id: id2, type, title, x, y, value, segments, tone, hidden, description, assignees: [], paused: false };
  }
  function initialDocument() {
    return {
      schemaVersion: 1,
      version: 0,
      nextId: 7,
      previous: null,
      receipts: [],
      log: [],
      board: {
        title: "\u739B\u7518\u6BD4 \xB7 \u96E8\u5EAD\u7684\u5931\u63A7\u4EEA\u5F0F",
        nodes: [
          node("ritual", "clock", "\u4EEA\u5F0F\u5931\u63A7", 0, 0, 4, 6, "crisis", "\u6BCF\u6B21\u5C40\u52BF\u63A8\u8FDB\u589E\u52A0\u4E00\u683C\uFF1B\u586B\u6EE1\u540E\u9B54\u529B\u6CC4\u6F0F\u589E\u52A0\u4E24\u683C\u3002"),
          node("leak", "clock", "\u9B54\u529B\u6CC4\u6F0F", 400, 0, 3, 6, "crisis", "\u8FBE\u5230\u4E94\u683C\u65F6\uFF0C\u5C01\u5370\u4E0B\u7684\u79D8\u5BC6\u5C06\u5411\u6240\u6709\u4EBA\u63ED\u9732\u3002"),
          node("sealed", "note", "\u5C01\u5370\u7834\u88C2 \xB7 \u5B9E\u9A8C\u4F53\u82CF\u9192", 800, 0, 0, 4, "crisis", "\u4E00\u56E2\u62AB\u7740\u96E8\u5E55\u7684\u9B54\u6CD5\u751F\u547D\u8131\u79BB\u5C01\u5370\uFF0C\u6B63\u5728\u5BFB\u627E\u81EA\u5DF1\u7684\u540D\u5B57\u3002", true),
          node("evacuation", "clock", "\u7EC4\u7EC7\u5B66\u751F\u64A4\u79BB", 0, 330, 1, 4, "goal", "\u73A9\u5BB6\u53EF\u4EE5\u8BA4\u9886\u534F\u52A9\u3002\u6240\u6709\u4EBA\u5B89\u5168\u4E4B\u540E\uFF0CGM \u5C06\u65F6\u949F\u63A8\u8FDB\u81F3\u5B8C\u6210\u3002"),
          node("repair", "clock", "\u7A33\u5B9A\u6CD5\u9635", 400, 330, 2, 4, "goal", "\u4FEE\u590D\u5B8C\u6210\u540E\uFF0C\u540C\u65F6\u6682\u505C\u4EEA\u5F0F\u5931\u63A7\u4E0E\u9B54\u529B\u6CC4\u6F0F\u3002"),
          node("supplies", "resource", "\u5E94\u6025\u7269\u8D44", 800, 330, 3, 6, "neutral", "\u7531 GM \u6309\u53D9\u4E8B\u88C1\u5B9A\u6D88\u8017\uFF1B\u76EE\u524D\u5269\u4F59\u4E09\u4EFD\u3002")
        ],
        edges: [
          { id: "rule-1", source: "ritual", target: "leak", label: "\u586B\u6EE1\u65F6 \xB7 \u6CC4\u6F0F +2", event: "complete", action: "advance", amount: 2 },
          { id: "rule-2", source: "leak", target: "sealed", label: "\u8FBE\u5230 5 \u683C \xB7 \u516C\u5F00\u79D8\u5BC6", event: "threshold", threshold: 5, action: "reveal" },
          { id: "rule-3", source: "repair", target: "ritual", label: "\u4FEE\u590D\u5B8C\u6210 \xB7 \u6682\u505C\u5371\u673A", event: "complete", action: "pause" },
          { id: "rule-4", source: "repair", target: "leak", label: "\u4FEE\u590D\u5B8C\u6210 \xB7 \u6682\u505C\u6CC4\u6F0F", event: "complete", action: "pause" }
        ]
      }
    };
  }
  function snapshot(doc, actor2) {
    const nodes = doc.board.nodes.filter((n) => actor2.canManage || !n.hidden).map((n) => clone(n));
    const visible = new Set(nodes.map((n) => n.id));
    const edges = doc.board.edges.filter((e) => visible.has(e.source) && visible.has(e.target)).map((e) => actor2.canManage ? clone(e) : { id: e.id, source: e.source, target: e.target, label: "\u5173\u8054" });
    return {
      version: doc.version,
      title: doc.board.title,
      nodes,
      edges,
      userId: actor2.id,
      canManage: actor2.canManage,
      canInteract: actor2.canInteract,
      canUndo: actor2.canManage && doc.previous !== null && doc.previous.actor === actor2.id,
      log: actor2.canManage ? clone(doc.log) : []
    };
  }
  function record(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) fail("INVALID_PARAMS", "\u9700\u8981\u5BF9\u8C61\u53C2\u6570\u3002");
    return input;
  }
  function text(input, max, fallback) {
    if (input === void 0 && fallback !== void 0) return fallback;
    if (typeof input !== "string" || input.length > max) fail("INVALID_PARAMS", `\u6587\u672C\u4E0D\u5F97\u8D85\u8FC7 ${max} \u4E2A\u5B57\u7B26\u3002`);
    return input;
  }
  function integer(input, min, max, fallback) {
    if (input === void 0 && fallback !== void 0) return fallback;
    if (!Number.isSafeInteger(input) || input < min || input > max) fail("INVALID_PARAMS", `\u6570\u503C\u5E94\u4E3A ${min} \u81F3 ${max} \u7684\u6574\u6570\u3002`);
    return input;
  }
  function boolean(input, fallback) {
    if (input === void 0 && fallback !== void 0) return fallback;
    if (typeof input !== "boolean") fail("INVALID_PARAMS", "\u9700\u8981\u5E03\u5C14\u503C\u3002");
    return input;
  }
  function id(input) {
    const value = text(input, 80);
    if (!/^[A-Za-z0-9._:-]+$/.test(value)) fail("INVALID_PARAMS", "ID \u683C\u5F0F\u65E0\u6548\u3002");
    return value;
  }
  function choice(input, choices, fallback) {
    if (input === void 0 && fallback !== void 0) return fallback;
    if (!choices.includes(input)) fail("INVALID_PARAMS", "\u9009\u9879\u4E0D\u53D7\u652F\u6301\u3002");
    return input;
  }
  function normalizeRequest(raw) {
    const input = record(raw);
    const requestId = id(input.requestId);
    const expectedVersion = input.expectedVersion === void 0 ? void 0 : integer(input.expectedVersion, 0, Number.MAX_SAFE_INTEGER);
    const cmd = record(input.command);
    let command;
    switch (cmd.type) {
      case "adjust":
        command = { type: "adjust", nodeId: id(cmd.nodeId), delta: integer(cmd.delta, -12, 12) };
        break;
      case "move": {
        if (typeof cmd.x !== "number" || typeof cmd.y !== "number" || !Number.isFinite(cmd.x) || !Number.isFinite(cmd.y)) fail("INVALID_PARAMS", "\u5750\u6807\u5FC5\u987B\u662F\u6709\u9650\u6570\u503C\u3002");
        command = { type: "move", nodeId: id(cmd.nodeId), x: integer(Math.round(cmd.x), -1e4, 1e4), y: integer(Math.round(cmd.y), -1e4, 1e4) };
        break;
      }
      case "create":
        command = { type: "create", nodeType: choice(cmd.nodeType, ["clock", "note", "resource"]), title: text(cmd.title, 64), segments: integer(cmd.segments, 1, 12, 6), tone: choice(cmd.tone, ["crisis", "goal", "neutral"], "neutral"), hidden: boolean(cmd.hidden, false), x: integer(cmd.x, -1e4, 1e4, 0), y: integer(cmd.y, -1e4, 1e4, 0), description: text(cmd.description, 240, "") };
        break;
      case "update":
        command = { type: "update", nodeId: id(cmd.nodeId), ...cmd.title === void 0 ? {} : { title: text(cmd.title, 64) }, ...cmd.description === void 0 ? {} : { description: text(cmd.description, 240) } };
        break;
      case "visibility":
        command = { type: "visibility", nodeId: id(cmd.nodeId), hidden: boolean(cmd.hidden) };
        break;
      case "connect":
        command = { type: "connect", source: id(cmd.source), target: id(cmd.target), event: choice(cmd.event, ["complete", "advance", "threshold"]), action: choice(cmd.action, ["advance", "reveal", "pause"]), ...cmd.threshold === void 0 ? {} : { threshold: integer(cmd.threshold, 1, 12) }, amount: integer(cmd.amount, -12, 12, 1), label: text(cmd.label, 64, "") };
        break;
      case "advance": {
        if (!Array.isArray(cmd.nodeIds) || cmd.nodeIds.length === 0 || cmd.nodeIds.length > MAX_NODES) fail("INVALID_PARAMS", "\u8BF7\u9009\u62E9\u8981\u63A8\u8FDB\u7684\u65F6\u949F\u3002");
        const nodeIds = cmd.nodeIds.map(id);
        if (new Set(nodeIds).size !== nodeIds.length) fail("INVALID_PARAMS", "\u6279\u91CF\u64CD\u4F5C\u4E0D\u80FD\u91CD\u590D\u5305\u542B\u540C\u4E00\u8282\u70B9\u3002");
        command = { type: "advance", nodeIds, delta: integer(cmd.delta, -12, 12, 1) };
        break;
      }
      case "claim":
        command = { type: "claim", nodeId: id(cmd.nodeId) };
        break;
      case "undo":
        command = { type: "undo" };
        break;
      case "reset":
        command = { type: "reset" };
        break;
      default:
        return fail("INVALID_PARAMS", "\u64CD\u4F5C\u4E0D\u53D7\u652F\u6301\u3002");
    }
    return { requestId, expectedVersion, command };
  }
  function findNode(doc, nodeId) {
    const found = doc.board.nodes.find((n) => n.id === nodeId);
    if (!found) fail("NOT_FOUND", "\u8282\u70B9\u4E0D\u5B58\u5728\u6216\u5F53\u524D\u4E0D\u53EF\u89C1\u3002");
    return found;
  }
  function adjust(doc, nodeId, delta, queue) {
    const target = findNode(doc, nodeId);
    if (target.type === "note") fail("INVALID_PARAMS", "\u4FE1\u606F\u5361\u6CA1\u6709\u8FDB\u5EA6\u3002");
    if (target.paused) return false;
    const from = target.value;
    const to = Math.max(0, Math.min(target.segments, from + delta));
    target.value = to;
    if (from !== to) queue.push({ nodeId, from, to });
    return from !== to;
  }
  function hasCycle(edges) {
    const visited = /* @__PURE__ */ new Set();
    const visiting = /* @__PURE__ */ new Set();
    function visit(id2) {
      if (visiting.has(id2)) return true;
      if (visited.has(id2)) return false;
      visiting.add(id2);
      for (const edge of edges.filter((e) => e.source === id2)) if (visit(edge.target)) return true;
      visiting.delete(id2);
      visited.add(id2);
      return false;
    }
    return edges.some((e) => visit(e.source));
  }
  function executeRules(doc, queue, descriptions) {
    const fired = /* @__PURE__ */ new Set();
    let count = 0;
    while (queue.length) {
      const change = queue.shift();
      const source = findNode(doc, change.nodeId);
      for (const edge of doc.board.edges) {
        if (edge.source !== source.id || fired.has(edge.id)) continue;
        const threshold = edge.event === "complete" ? source.segments : edge.threshold;
        const matches = edge.event === "advance" ? change.to > change.from : threshold !== void 0 && change.from < threshold && change.to >= threshold;
        if (!matches) continue;
        fired.add(edge.id);
        if (++count > MAX_EFFECTS) fail("QUOTA_EXCEEDED", "\u672C\u6B21\u8054\u52A8\u8D85\u8FC7 32 \u6B21\uFF0C\u6574\u6B21\u64CD\u4F5C\u5DF2\u53D6\u6D88\u3002");
        const target = findNode(doc, edge.target);
        if (edge.action === "advance") adjust(doc, target.id, edge.amount || 0, queue);
        if (edge.action === "reveal") target.hidden = false;
        if (edge.action === "pause") target.paused = true;
        descriptions.push(`${source.title}\uFF1A${edge.label || "\u89E6\u53D1\u8054\u52A8"}`);
      }
    }
  }
  function applyCommand(current, actor2, raw) {
    const request = normalizeRequest(raw);
    const command = request.command;
    if (!actor2.id) fail("USER_CONTEXT_REQUIRED", "\u9700\u8981\u771F\u5B9E\u7528\u6237\u4F1A\u8BDD\u3002");
    if (command.type !== "claim" && !actor2.canManage) fail("PERMISSION_DENIED", "\u6B64\u64CD\u4F5C\u4EC5\u9650 GM\u3002");
    if (command.type === "claim" && !actor2.canInteract) fail("PERMISSION_DENIED", "\u89C2\u4F17\u65E0\u6CD5\u8BA4\u9886\u4EFB\u52A1\u3002");
    const fingerprint = JSON.stringify(command);
    const receipt = current.receipts.find((r) => r.actor === actor2.id && r.id === request.requestId);
    if (receipt) {
      if (receipt.fingerprint !== fingerprint) fail("INVALID_PARAMS", "\u540C\u4E00\u4E2A requestId \u4E0D\u80FD\u7528\u4E8E\u4E0D\u540C\u7684\u64CD\u4F5C\u3002");
      return { document: clone(current), duplicate: true };
    }
    if (request.expectedVersion !== void 0 && current.version !== request.expectedVersion) fail("REVISION_CONFLICT", "\u753B\u677F\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u65B0\u64CD\u4F5C\u3002");
    const next = clone(current);
    const before = { actor: actor2.id, board: clone(current.board), nextId: current.nextId, log: clone(current.log) };
    const queue = [];
    const descriptions = [];
    switch (command.type) {
      case "adjust":
        adjust(next, command.nodeId, command.delta, queue);
        descriptions.push("\u8C03\u6574\u8FDB\u5EA6");
        break;
      case "advance":
        for (const nodeId of command.nodeIds) adjust(next, nodeId, command.delta, queue);
        descriptions.push("\u6279\u91CF\u63A8\u8FDB\u5C40\u52BF");
        break;
      case "move": {
        const target = findNode(next, command.nodeId);
        target.x = command.x;
        target.y = command.y;
        descriptions.push("\u79FB\u52A8\u8282\u70B9");
        break;
      }
      case "create": {
        if (next.board.nodes.length >= MAX_NODES) fail("QUOTA_EXCEEDED", "\u57FA\u7840 demo \u6700\u591A\u652F\u6301 24 \u4E2A\u8282\u70B9\u3002");
        if (!command.title.trim()) fail("INVALID_PARAMS", "\u8BF7\u8F93\u5165\u8282\u70B9\u540D\u79F0\u3002");
        const nodeId = `node-${next.nextId++}`;
        next.board.nodes.push(node(nodeId, command.nodeType, command.title, command.x || 0, command.y || 0, 0, command.segments || 6, command.tone || "neutral", command.description || "", !!command.hidden));
        descriptions.push(`\u521B\u5EFA\u300C${command.title}\u300D`);
        break;
      }
      case "update": {
        const target = findNode(next, command.nodeId);
        if (command.title !== void 0) {
          if (!command.title.trim()) fail("INVALID_PARAMS", "\u540D\u79F0\u4E0D\u80FD\u4E3A\u7A7A\u3002");
          target.title = command.title;
        }
        if (command.description !== void 0) target.description = command.description;
        descriptions.push("\u4FEE\u6539\u8282\u70B9");
        break;
      }
      case "visibility":
        findNode(next, command.nodeId).hidden = command.hidden;
        descriptions.push(command.hidden ? "\u9690\u85CF\u8282\u70B9" : "\u516C\u5F00\u8282\u70B9");
        break;
      case "connect": {
        const source = findNode(next, command.source);
        const target = findNode(next, command.target);
        if (source.id === target.id || source.type === "note") fail("INVALID_PARAMS", "\u8BF7\u4ECE\u6709\u8FDB\u5EA6\u7684\u8282\u70B9\u8FDE\u63A5\u81F3\u53E6\u4E00\u4E2A\u8282\u70B9\u3002");
        if (command.action === "advance" && target.type === "note") fail("INVALID_PARAMS", "\u4FE1\u606F\u5361\u4E0D\u652F\u6301\u589E\u52A0\u8FDB\u5EA6\uFF0C\u8BF7\u9009\u62E9\u516C\u5F00\u3002");
        if (command.action === "advance" && command.amount === 0) fail("INVALID_PARAMS", "\u8054\u52A8\u589E\u91CF\u4E0D\u80FD\u4E3A\u96F6\u3002");
        if (command.event === "threshold" && (!command.threshold || command.threshold > source.segments)) fail("INVALID_PARAMS", "\u9608\u503C\u5FC5\u987B\u5728\u6E90\u8282\u70B9\u8FDB\u5EA6\u8303\u56F4\u5185\u3002");
        if (next.board.edges.length >= MAX_EDGES) fail("QUOTA_EXCEEDED", "\u57FA\u7840 demo \u6700\u591A\u652F\u6301 48 \u6761\u89C4\u5219\u3002");
        const edge = { id: `edge-${next.nextId++}`, source: source.id, target: target.id, event: command.event, action: command.action, amount: command.amount, threshold: command.threshold, label: command.label || `${command.event === "complete" ? "\u586B\u6EE1\u65F6" : command.event === "threshold" ? `\u8FBE\u5230 ${command.threshold}` : "\u63A8\u8FDB\u65F6"} \xB7 ${command.action === "reveal" ? "\u516C\u5F00" : command.action === "pause" ? "\u6682\u505C" : `\u8FDB\u5EA6 ${command.amount > 0 ? "+" : ""}${command.amount}`}` };
        if (next.board.edges.some((e) => e.source === edge.source && e.target === edge.target && e.event === edge.event && e.action === edge.action && e.threshold === edge.threshold)) fail("INVALID_PARAMS", "\u8BE5\u8054\u52A8\u5DF2\u5B58\u5728\u3002");
        if (hasCycle([...next.board.edges, edge])) fail("INVALID_PARAMS", "\u57FA\u7840 demo \u4E0D\u63A5\u53D7\u5FAA\u73AF\u8054\u52A8\u3002");
        next.board.edges.push(edge);
        descriptions.push("\u5EFA\u7ACB\u8282\u70B9\u8054\u52A8");
        break;
      }
      case "claim": {
        const target = findNode(next, command.nodeId);
        if (target.hidden && !actor2.canManage) fail("NOT_FOUND", "\u8282\u70B9\u4E0D\u5B58\u5728\u6216\u5F53\u524D\u4E0D\u53EF\u89C1\u3002");
        if (target.tone !== "goal" || target.type !== "clock" || target.paused || target.value >= target.segments) fail("INVALID_PARAMS", "\u53EA\u80FD\u8BA4\u9886\u5C1A\u672A\u5B8C\u6210\u7684\u76EE\u6807\u65F6\u949F\u3002");
        target.assignees = target.assignees.includes(actor2.id) ? target.assignees.filter((id2) => id2 !== actor2.id) : [...target.assignees, actor2.id];
        if (target.assignees.length > 12) fail("QUOTA_EXCEEDED", "\u5355\u4E2A\u4EFB\u52A1\u6700\u591A\u652F\u6301 12 \u540D\u53C2\u4E0E\u8005\u3002");
        descriptions.push("\u53C2\u4E0E\u8005\u8C03\u6574\u4EFB\u52A1\u8BA4\u9886");
        break;
      }
      case "undo": {
        if (!current.previous || current.previous.actor !== actor2.id) fail("PERMISSION_DENIED", "\u53EA\u80FD\u64A4\u9500\u81EA\u5DF1\u6700\u8FD1\u4E00\u6B21\u3001\u5C1A\u672A\u88AB\u5176\u4ED6\u64CD\u4F5C\u8986\u76D6\u7684 GM \u64CD\u4F5C\u3002");
        const publicIds = new Set(current.board.nodes.filter((n) => !n.hidden).map((n) => n.id));
        next.board = clone(current.previous.board);
        for (const restored of next.board.nodes) if (publicIds.has(restored.id)) restored.hidden = false;
        next.nextId = Math.max(current.nextId, current.previous.nextId);
        descriptions.push("\u64A4\u9500\u6700\u8FD1\u4E8B\u52A1\uFF1B\u5DF2\u7ECF\u516C\u5F00\u7684\u4FE1\u606F\u4FDD\u6301\u516C\u5F00");
        break;
      }
      case "reset":
        next.board = initialDocument().board;
        next.nextId = Math.max(current.nextId, 7);
        descriptions.push("\u91CD\u65B0\u5E03\u7F6E\u6F14\u793A\u573A\u666F");
        break;
    }
    executeRules(next, queue, descriptions);
    next.version = current.version + 1;
    next.previous = command.type === "undo" || command.type === "claim" ? null : before;
    next.log = [...current.log, { version: next.version, text: descriptions.join("\uFF1B") }].slice(-8);
    next.receipts = [...current.receipts, { actor: actor2.id, id: request.requestId, fingerprint, version: next.version }].slice(-MAX_RECEIPTS);
    if (utf8Bytes(JSON.stringify(next)) > MAX_DOCUMENT_BYTES) fail("PAYLOAD_TOO_LARGE", "\u753B\u677F\u53CA\u64A4\u9500\u8BB0\u5F55\u8D85\u8FC7 demo \u7684 48 KiB \u9884\u7B97\uFF0C\u8BF7\u51CF\u5C11\u5185\u5BB9\u3002");
    return { document: next, duplicate: false };
  }

  // backend/worker.ts
  function actor(ctx) {
    if (ctx.kind !== "foreground" || !ctx.executionUser || !ctx.channelId) fail("USER_CONTEXT_REQUIRED", "\u9700\u8981\u9891\u9053\u5185\u7684\u771F\u5B9E\u7528\u6237\u4F1A\u8BDD\u3002");
    const user = ctx.executionUser;
    return { id: user.id, canManage: user.canManageWorld === true || user.canManageChannel === true, canInteract: user.canSendMessage === true };
  }
  async function readDocument() {
    const stored = await sealchat.storage.get(STORAGE_KEY);
    if (!stored) return { document: initialDocument(), revision: 0 };
    if (stored.value.schemaVersion !== 1) fail("CONFIG_REQUIRED", "\u753B\u677F\u6570\u636E\u7248\u672C\u4E0D\u53D7\u652F\u6301\uFF0C\u8BF7\u5148\u8FC1\u79FB\u3002");
    return { document: stored.value, revision: stored.revision };
  }
  sealchat.rpc.handle("board.get", async (ctx) => {
    const viewer = actor(ctx);
    const state = await readDocument();
    return snapshot(state.document, viewer);
  });
  sealchat.rpc.handle("board.node", async (ctx, input) => {
    const viewer = actor(ctx);
    const state = await readDocument();
    return snapshot(state.document, viewer).nodes.find((n) => n.id === input?.nodeId) || null;
  });
  sealchat.rpc.handle("board.command", async (ctx, input) => {
    const viewer = actor(ctx);
    for (let attempt = 0; attempt < 4; attempt++) {
      const state = await readDocument();
      const result = applyCommand(state.document, viewer, input);
      if (!result.duplicate) {
        try {
          await sealchat.storage.set(STORAGE_KEY, result.document, { ifRevision: state.revision });
        } catch (error) {
          if (error.code === "REVISION_CONFLICT" && attempt < 3) continue;
          throw error;
        }
      }
      const response = snapshot(result.document, viewer);
      try {
        await sealchat.events.publishChannel("board.changed", { version: result.document.version });
      } catch {
        response.notificationPending = true;
      }
      return response;
    }
    return fail("REVISION_CONFLICT", "\u753B\u677F\u66F4\u65B0\u9891\u7E41\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5\u3002");
  });
})();
