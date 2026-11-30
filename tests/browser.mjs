import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { validateP0Config } from "../p0-client.mjs";

const root = new URL("../", import.meta.url);
const input = await readFile(new URL("./photo.base64", import.meta.url), "utf8");

const sdk = `
let session, saved;
const calls = globalThis.testCalls = [];
const fetchActual = fetch.bind(globalThis);
globalThis.fetch = async (url, options) => {
  if (!String(url).startsWith("http://127.0.0.1:54321/functions/v1/report-media")) return fetchActual(url, options);
  const action = new URL(url).searchParams.get("action");
  if (action === "upload") {
    const body = options.body;
    const bytes = new Uint8Array(await body.arrayBuffer());
    calls.push({ action, type: body.type, jpeg: bytes[0] === 255 && bytes[1] === 216,
      exif: new TextDecoder("latin1").decode(bytes).includes("P0-synthetic-fixture") });
  }
  if (action === "delete") { saved = undefined; calls.push({ action }); }
  return Response.json({ok:true});
};
export function createClient(url) {
  if (url !== "http://127.0.0.1:54321") throw Error("unexpected endpoint");
  return {
    auth: {
      getSession: async () => ({ data: { session } }),
      signInAnonymously: async () => {
        calls.push({action:"guest"});
        session = { user: { id: "test-guest" }, access_token: "test-token" };
        return { data: { session } };
      }
    },
    storage: {from:(bucket)=>({createSignedUrl:async()=>{if(bucket!=="report-images-clean-p1")throw Error("unexpected photo bucket");return {data:{signedUrl:"data:image/jpeg;base64,${input.trim()}"}}}})},
    functions: { invoke: async (name, options) => {
      calls.push({action:name, ...options.body});
      return {data:{address:"Teststraße, 90402 Nürnberg"}};
    }},
    from(name) {
      return {
        insert(fields) {
          calls.push({action:"insert",fields});
          saved = {...fields,id:1,report_number:"TEST-1",status:"submitted"};
          return {select:()=>({single:async()=>({data:saved})})};
        },
        select:()=>({eq:()=>name === "reports"
          ? {order:()=>({range:async()=>({data:saved?[saved]:[]})})}
          : Promise.resolve({data:[{image_url:"test-guest/1/photo.jpg",storage_bucket:"report-images-clean-p1"}]})})
      };
    }
  };
}
`;

test("Lokaler Browser akzeptiert ausschließlich die lokale API", () => {
  for (const url of ["https://example.org:54321", "http://localhost:54320", "http://localhost:54321/?x", "http://user@localhost:54321"]) {
    assert.throws(() => validateP0Config({ url, publicKey: "test" }));
  }
  assert.equal(validateP0Config({url:"http://localhost:54321",publicKey:"test"}).url, "http://localhost:54321");
});

test("Chromium: deutscher Meldeablauf, EXIF, Löschung und schmale Ansicht", { timeout: 30000 }, async () => {
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, "http://localhost").pathname;
    if (path === "/p0-config.json") {
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({ url: "http://127.0.0.1:54321", publicKey: "synthetic-key" }));
    } else if (path === "/p0-sdk.mjs") {
      response.setHeader("Content-Type", "text/javascript"); response.end(sdk);
    } else if (["/", "/p0-client.mjs", "/p0-photo.mjs", "/trashwatch.css"].includes(path)) {
      const isHtml = path === "/";
      response.setHeader("Content-Type", isHtml ? "text/html; charset=utf-8" : path.endsWith(".css") ? "text/css" : "text/javascript");
      response.end(await readFile(new URL(isHtml ? "index.html" : path.slice(1), root)));
    } else { response.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const profile = await mkdtemp(join(tmpdir(), "trashwatch-browser-"));
  const browser = spawn(process.env.CHROMIUM || "chromium", [
    "--headless", "--no-sandbox", "--disable-dev-shm-usage", "--no-first-run",
    "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank",
  ], { stdio: "ignore" });
  let websocket;
  try {
    let debug;
    for (let i = 0; i < 80 && !debug; i++) {
      debug = await readFile(join(profile, "DevToolsActivePort"), "utf8").catch(() => null);
      if (!debug) await delay(100);
    }
    assert.ok(debug, "Chromium DevTools konnte nicht starten.");
    const [tab] = await (await fetch("http://127.0.0.1:" + debug.split("\n")[0] + "/json/list")).json();
    websocket = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { websocket.onopen = resolve; websocket.onerror = reject; });
    let id = 0;
    const pending = new Map();
    websocket.onmessage = ({ data }) => {
      const result = JSON.parse(data);
      pending.get(result.id)?.(result);
      pending.delete(result.id);
    };
    const send = (method, params) => new Promise(resolve => {
      pending.set(++id, resolve);
      websocket.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async expression => {
      const { result, error } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      assert.ok(!error && !result.exceptionDetails, result?.exceptionDetails?.exception?.description ?? "Browserfehler");
      return result.result.value;
    };
    await send("Emulation.setDeviceMetricsOverride", { width: 320, height: 850, mobile: true, deviceScaleFactor: 2 });
    await send("Page.navigate", { url: "http://127.0.0.1:" + server.address().port + "/" });
    for (let i = 0; i < 60; i++) {
      if (await evaluate('document.querySelector("#msg")?.textContent.startsWith("Bereit")')) break;
      await delay(70);
    }
    const layout = await evaluate(`(() => {
      const view = document.querySelector(".report-layout");
      const nav = document.querySelector("#navMeld");
      return {
        sheets: document.styleSheets.length,
        columns: getComputedStyle(view).gridTemplateColumns.split(" ").length,
        navHeight: nav.getBoundingClientRect().height
      };
    })()`);
    assert.equal(layout.sheets, 1);
    assert.equal(layout.columns, 1);
    assert.ok(layout.navHeight >= 44);
    for (const width of [390, 768, 1280]) {
      await send("Emulation.setDeviceMetricsOverride", { width, height:900, mobile:width < 900, deviceScaleFactor:1 });
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true, "Seitlicher Überlauf bei " + width);
    }
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".report-layout")).gridTemplateColumns.split(" ").length'), 2);
    await send("Emulation.setEmulatedMedia", { features: [{ name:"prefers-color-scheme", value:"dark" },
      { name:"prefers-reduced-motion", value:"reduce" }] });
    assert.equal(await evaluate('getComputedStyle(document.documentElement).getPropertyValue("--canvas").trim()'), "#121c17");
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".intro")).animationName'), "none");
    await send("Emulation.setDeviceMetricsOverride", { width:320, height:850, mobile:true, deviceScaleFactor:2 });

    const state = await evaluate(`(async () => {
      const get = id => document.getElementById(id);
      const wait = async f => { for (let i=0; i<60 && !f(); i++) await new Promise(r=>setTimeout(r,25)); if(!f())throw Error("Zustand nicht erreicht"); };
      const initial = get("msg").textContent;
      const logo = !!document.querySelector("header svg path");
      const fits = document.documentElement.scrollWidth === 320;
      get("navMine").click();
      await wait(() => get("mineMsg").textContent.startsWith("Noch keine"));
      const mineFocus = document.activeElement.id;
      get("navMeld").click();
      const reportFocus = document.activeElement.id;
      document.querySelector("#categories button").click();
      get("form").requestSubmit();
      const validation = get("msg").textContent;
      Object.defineProperty(navigator, "geolocation", { value: { getCurrentPosition: cb => cb({coords:{latitude:49.45,longitude:11.08}}) } });
      get("gps").click();
      const link = get("mapLink").href;
      get("address").value = "Manueller Fundort";
      get("address").dispatchEvent(new Event("input"));
      const manualClearedGps = get("mapLink").hidden && get("loc").textContent.startsWith("GPS entfernt");
      get("gps").click();
      get("reverse").click();
      await wait(() => get("city").value === "Nürnberg");
      get("placeType").value = "park";
      get("placeType").dispatchEvent(new Event("change"));
      const route = get("routing").textContent;
      const transfer = new DataTransfer();
      const bytes = Uint8Array.from(atob(${JSON.stringify(input.trim())}), c=>c.charCodeAt(0));
      transfer.items.add(new File([bytes], "synthetisch.jpg", {type:"image/jpeg"}));
      get("photo").files = transfer.files;
      get("photo").dispatchEvent(new Event("change"));
      const preview = !get("preview").hidden && get("preview").src.startsWith("blob:");
      get("form").requestSubmit();
      await wait(() => !get("success").hidden);
      const number = get("number").textContent;
      get("navMine").click();
      await wait(() => !!get("reportList").querySelector("button"));
      await wait(() => !!get("reportList").querySelector("[aria-label]"));
      get("reportList").querySelector("[aria-label]").click();
      await wait(() => get("photoDialog").open);
      get("closePhoto").click();
      await wait(() => !get("photoDialog").open);
      window.confirm = () => true;
      get("reportList").querySelector("button").click();
      await wait(() => get("mineMsg").textContent.startsWith("Noch keine"));
      return {initial,logo,fits,mineFocus,reportFocus,validation,link,manualClearedGps,route,preview,number,calls:testCalls};
    })()`);
    assert.match(state.initial, /^Bereit/);
    assert.equal(state.logo, true);
    assert.equal(state.fits, true);
    assert.equal(state.mineFocus, "mineTitle");
    assert.equal(state.reportFocus, "meldTitle");
    assert.match(state.validation, /Fundort/);
    assert.match(state.link, /49\.45/);
    assert.match(state.route, /SÖR/);
    assert.equal(state.manualClearedGps, true);
    assert.equal(state.preview, true);
    assert.equal(state.number, "TEST-1");
    assert.deepEqual(state.calls.map(call => call.action), ["guest", "reverse-geocode", "insert", "upload", "delete"]);
    assert.equal(state.calls[2].fields.latitude, 49.45);
    assert.equal("suggested_authority" in state.calls[2].fields, false);
    assert.deepEqual(state.calls[3], { action: "upload", type: "image/jpeg", jpeg: true, exif: false });
  } finally {
    websocket?.close();
    if (browser.pid && browser.exitCode === null) {
      const exited = new Promise(resolve => browser.once("exit", resolve));
      browser.kill();
      await Promise.race([exited, delay(3000)]);
    }
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
