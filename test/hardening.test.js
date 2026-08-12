const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const repositoryRoot = path.join(__dirname, "..");
const scriptPath = path.join(repositoryRoot, "powerdeletesuite.js");
const source = fs.readFileSync(scriptPath, "utf8");

function loadPd(setTimeoutImpl) {
  const context = {
    console: {
      groupCollapsed() {},
      groupEnd() {},
      log() {},
      table() {},
      warn() {},
    },
    setTimeout: setTimeoutImpl || setTimeout,
  };
  vm.createContext(context);
  vm.runInContext(
    source.replace(/pd\.init\(\);\s*$/, "globalThis.pd = pd;"),
    context
  );
  return { context, pd: context.pd };
}

function response(status, headers) {
  return {
    status,
    statusText: status === 429 ? "Too Many Requests" : "Server Error",
    getResponseHeader(name) {
      return headers[name.toLowerCase()] || null;
    },
  };
}

test("runtime UI assets are embedded and passive", () => {
  const { pd } = loadPd();
  const requiredIds = [
    "pd__form",
    "pd__export",
    "pd__submissions",
    "pd__comments",
    "pd__comments-edit",
    "pd__comments-edit-text",
    "pd__sub-list",
    "pd__score",
    "pd__score-num",
    "pd__date",
    "pd__date-num",
    "pd__gilded",
    "pd__saved",
    "pd__mod",
    "pd__remember",
    "progress_page",
    "progress_item",
  ];

  assert.doesNotMatch(pd.assets.centralForm, /<script|\son[a-z]+\s*=|javascript:/i);
  assert.doesNotMatch(pd.assets.centralForm, /https?:\/\/|\/\//i);
  assert.doesNotMatch(pd.assets.stylesheet, /url\s*\(|@import|https?:\/\//i);
  for (const id of requiredIds) {
    assert.match(pd.assets.centralForm, new RegExp(`id=["']${id}["']`));
  }
});

test("main script has no remote UI or update requests", () => {
  assert.doesNotMatch(source, /raw\.githubusercontent\.com/);
  assert.doesNotMatch(source, /PowerDeleteSuite\/wiki|PowerDeleteSuite\/new\.json/);
  assert.equal((source.match(/\$\.ajax\(/g) || []).length, 1);
});

test("every loader pins the current main script digest", () => {
  const digest = crypto.createHash("sha256").update(source).digest("hex");
  const loaders = ["bookmarklet.js", "powerdeletesuite.user.js", "README.md"];
  for (const loader of loaders) {
    const contents = fs.readFileSync(path.join(repositoryRoot, loader), "utf8");
    assert.match(contents, new RegExp(digest));
    assert.doesNotMatch(
      contents,
      /raw\.githubusercontent\.com\/(?!peroxy\/PowerDeleteSuite\/)/
    );
  }
});

async function runBookmarklet(fetchedSource) {
  const appended = [];
  const alerts = [];
  const context = {
    TextEncoder,
    alert(message) {
      alerts.push(message);
    },
    confirm() {
      throw new Error("location confirmation should not be used");
    },
    console: { error() {} },
    crypto: crypto.webcrypto,
    document: {
      createElement() {
        return {};
      },
      head: {
        appendChild(script) {
          appended.push(script);
        },
      },
      location: {
        hostname: "old.reddit.com",
        href: "https://old.reddit.com/user/test/overview",
      },
    },
    fetch() {
      return Promise.resolve({
        ok: true,
        text() {
          return Promise.resolve(fetchedSource);
        },
      });
    },
    window: {},
  };
  vm.createContext(context);
  vm.runInContext(
    fs.readFileSync(path.join(repositoryRoot, "bookmarklet.js"), "utf8"),
    context
  );
  await new Promise((resolve) => setTimeout(resolve, 10));
  return { alerts, appended };
}

test("bookmarklet executes the verified main script", async () => {
  const result = await runBookmarklet(source);
  assert.equal(result.alerts.length, 0);
  assert.equal(result.appended.length, 1);
  assert.equal(result.appended[0].textContent, source);
});

test("bookmarklet blocks modified main script content", async () => {
  const result = await runBookmarklet(source + "\n// modified");
  assert.equal(result.appended.length, 0);
  assert.match(result.alerts[0], /integrity check failed/);
});

test("ordinary delete failures are recorded and skipped without a prompt", () => {
  const { pd } = loadPd();
  const item = {
    kind: "t1",
    data: {
      id: "abc",
      link_id: "t3_parent",
      name: "t1_abc",
      subreddit: "testing",
    },
  };
  let continued = 0;
  pd.task = { items: [item], issues: [], info: { errors: 0 } };
  pd.config = { uh: "modhash" };
  pd.actions.children.handleSingle = function () {
    continued++;
  };
  pd.requests.send = function (options, handlers) {
    handlers.failure(response(500, {}), "error", "request failed");
  };

  pd.actions.delete(item);

  assert.equal(item.pdDeleteFailed, true);
  assert.equal(continued, 1);
  assert.equal(pd.task.issues.length, 1);
  assert.equal(pd.task.issues[0].action, "delete");
  assert.equal(pd.task.issues[0].status, 500);
  assert.doesNotMatch(pd.actions.delete.toString(), /confirm|prompt|retry/i);
});

test("ordinary edit failures are recorded and allowed to continue", () => {
  const { pd } = loadPd();
  const item = {
    kind: "t1",
    data: { id: "abc", name: "t1_abc", subreddit: "testing" },
  };
  let continued = 0;
  pd.task = {
    config: { editText: "replacement" },
    items: [item],
    issues: [],
    info: { errors: 0 },
  };
  pd.config = { uh: "modhash" };
  pd.actions.children.handleSingle = function () {
    continued++;
  };
  pd.requests.send = function (options, handlers) {
    handlers.failure(response(500, {}), "error", "request failed");
  };

  pd.actions.edit(item);

  assert.equal(item.pdEditFailed, true);
  assert.equal(continued, 1);
  assert.equal(pd.task.issues[0].action, "edit");
  assert.doesNotMatch(pd.actions.edit.toString(), /confirm|prompt|retry/i);
});

test("failed item flags prevent ordinary retry loops", () => {
  const { pd } = loadPd();
  const baseItem = {
    kind: "t1",
    data: {
      created_utc: 1,
      distinguished: null,
      gilded: 0,
      id: "abc",
      is_self: false,
      name: "t1_abc",
      saved: false,
      score: 1,
      subreddit: "testing",
    },
  };
  let deleted = 0;
  let finished = 0;
  pd.filters = {
    date: { enabled: false, gt: false },
    gilded: false,
    mod: false,
    saved: false,
    score: { enabled: false },
    subs: { enabled: false },
  };
  pd.ui.updateDisplay = function () {};
  pd.actions.delete = function () {
    deleted++;
  };
  pd.actions.children.finishItem = function () {
    finished++;
  };
  pd.actions.children.handleGroup = function () {};

  pd.task = {
    config: { isEditing: false, isRemovingComments: true },
    info: { ignoreReasons: {} },
    items: [{ ...baseItem, pdDeleteFailed: true }],
    paths: { sorts: ["new"] },
  };
  pd.actions.children.handleSingle();
  assert.equal(deleted, 0);
  assert.equal(finished, 1);

  pd.task.config.isEditing = true;
  pd.task.items = [{ ...baseItem, pdEditFailed: true }];
  pd.actions.children.handleSingle();
  assert.equal(deleted, 1);
});

test("429 responses pause, slow down, and retry automatically", () => {
  const waits = [];
  const { context, pd } = loadPd(function (callback, delay) {
    waits.push(delay);
    callback();
  });
  const limited = response(429, {
    "retry-after": "30",
    "x-ratelimit-remaining": "0",
    "x-ratelimit-reset": "30",
  });
  let requests = 0;
  let succeeded = 0;
  context.$ = function () {};
  context.$.ajax = function () {
    requests++;
    return {
      then(success, failure) {
        if (requests === 1) {
          failure(limited, "error", "rate limited");
        } else {
          success({ data: {} }, "success", response(200, {}));
        }
      },
    };
  };
  pd.task = { issues: [], info: { ajaxCalls: 0, errors: 0 } };
  pd.requests.reset();
  pd.requests.setStatus = function () {};

  pd.requests.send(
    { url: "/api/del" },
    {
      success() {
        succeeded++;
      },
      failure() {
        assert.fail("rate-limited request should have recovered");
      },
    },
    { action: "delete" }
  );

  assert.equal(requests, 2);
  assert.equal(succeeded, 1);
  assert.equal(pd.task.info.ajaxCalls, 2);
  assert.equal(pd.task.issues.length, 1);
  assert.equal(pd.task.issues[0].action, "rate-limit");
  assert.equal(pd.task.issues[0].retry, true);
  assert.equal(pd.task.issues[0].retryInSeconds, 30);
  assert.equal(pd.requests.delayMs, 20000);
  assert.equal(waits[0], 0);
  assert.ok(waits[1] >= 29000 && waits[1] <= 30000);
});

test("persistent 429 responses stop after the configured retry limit", () => {
  const { context, pd } = loadPd(function (callback) {
    callback();
  });
  const limited = response(429, { "retry-after": "1" });
  let requests = 0;
  let failures = 0;
  context.$ = function () {};
  context.$.ajax = function () {
    requests++;
    return {
      then(success, failure) {
        failure(limited, "error", "rate limited");
      },
    };
  };
  pd.task = { issues: [], info: { ajaxCalls: 0, errors: 0 } };
  pd.requests.reset();
  pd.requests.setStatus = function () {};

  pd.requests.send(
    { url: "/api/del" },
    {
      success() {
        assert.fail("persistent rate limiting must not report success");
      },
      failure() {
        failures++;
      },
    },
    { action: "delete" }
  );

  assert.equal(requests, pd.requests.maxRateLimitRetries + 1);
  assert.equal(failures, 1);
  assert.equal(pd.task.info.ajaxCalls, requests);
  assert.equal(pd.task.issues.length, requests);
  assert.equal(pd.task.issues.at(-1).retry, false);
});

test("rate-limit headers can increase the normal request spacing", () => {
  const { pd } = loadPd();
  pd.requests.reset();
  pd.requests.updateDelayFromHeaders(
    response(200, {
      "x-ratelimit-remaining": "2",
      "x-ratelimit-reset": "60",
    })
  );
  assert.equal(pd.requests.delayMs, 30500);
});

test("an exhausted response quota pauses until the reset window", () => {
  const { pd } = loadPd();
  pd.requests.reset();
  pd.requests.updateDelayFromHeaders(
    response(200, {
      "x-ratelimit-remaining": "0",
      "x-ratelimit-reset": "45",
    })
  );
  assert.ok(pd.requests.nextAt - Date.now() >= 44900);
});
