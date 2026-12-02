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

test("Chromium: deutscher Meldeablauf, EXIF, Löschung und schmale Ansicht", { timeout: 30000 }, async t => {
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, "http://localhost").pathname;
    const betaRoot = process.env.TRASHWATCH_BETA_STACK;
    if (betaRoot && path === "/beta/beta-config.json") {
      response.setHeader("Content-Type","application/json");
      response.end(JSON.stringify({ url:"http://127.0.0.1:54321", publicKey:"sb_publishable_synthetic" }));
      return;
    }
    if (betaRoot && path === "/beta/p0-sdk.mjs") {
      response.setHeader("Content-Type","text/javascript");
      response.end(`
        let email = "";
        export function createClient() {
          return {
            auth: {
              getUser: async () => ({ data:{ user:email ? {id:"test-beta",is_anonymous:false} : null } }),
              signInWithPassword: async credentials => { email = credentials.email; return {}; },
              signOut: async () => { email = ""; return {}; },
            },
            rpc: async () => ({ data:email === "allowed@example.test" }),
          };
        }
      `);
      return;
    }
    if (betaRoot && /^\/beta\/[a-z0-9.-]+$/.test(path)) {
      const file = path.slice("/beta/".length);
      response.setHeader("Content-Type", file.endsWith(".html") ? "text/html; charset=utf-8"
        : file.endsWith(".css") ? "text/css" : "text/javascript");
      const content = await readFile(join(betaRoot, "web", file)).catch(() => null);
      if (content) response.end(content);
      else response.writeHead(404).end();
      return;
    }
    if (path === "/p0-config.json") {
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({ url: "http://127.0.0.1:54321", publicKey: "synthetic-key" }));
    } else if (path === "/p0-sdk.mjs") {
      response.setHeader("Content-Type", "text/javascript"); response.end(sdk);
    } else if (["/", "/p0-client.mjs", "/p0-photo.mjs", "/authority.mjs", "/authority-regions.mjs", "/authority-municipalities.mjs", "/trashwatch.css", "/trashwatch-vorschau.html"].includes(path)) {
      const isHtml = path === "/" || path.endsWith(".html");
      response.setHeader("Content-Type", isHtml ? "text/html; charset=utf-8" : path.endsWith(".css") ? "text/css" : "text/javascript");
      response.end(await readFile(new URL(path === "/" ? "index.html" : path.slice(1), root)));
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
    const networkUrls = [];
    websocket.onmessage = ({ data }) => {
      const result = JSON.parse(data);
      if (result.method === "Network.requestWillBeSent") networkUrls.push(result.params.request.url);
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
      if (await evaluate('document.querySelector("#msg")?.textContent === ""')) break;
      await delay(70);
    }
    assert.equal(await evaluate('document.querySelector("#homeTitle").textContent'), "Deine Umwelt. Dein Einsatz.");
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".main-nav")).position'), "fixed");
    await evaluate('document.querySelector("#startReport").click(); true');
    const layout = await evaluate(`(() => {
      const view = document.querySelector(".report-layout");
      const nav = document.querySelector("#navMeld");
      return {
        sheets: document.styleSheets.length,
        columns: getComputedStyle(view).gridTemplateColumns.split(" ").length,
        navHeight: nav.getBoundingClientRect().height,
        actionsTouchNav: Math.abs(document.querySelector("#wizardActions").getBoundingClientRect().bottom -
          document.querySelector(".main-nav").getBoundingClientRect().top) <= 1
      };
    })()`);
    assert.equal(layout.sheets, 1);
    assert.equal(layout.columns, 1);
    assert.ok(layout.navHeight >= 44);
    assert.equal(layout.actionsTouchNav, true);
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
      get("form").requestSubmit();
      const validation = get("stepError").textContent;
      const cannotSkip = get("progress").value === 1 && testCalls.length === 0;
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
      const contact = get("routing").querySelector("a")?.href;
      const postalFilled = get("postalCode").value === "90402";
      get("district").value = "Nürnberger Land";
      get("district").dispatchEvent(new Event("input"));
      const conflict = !get("routing").querySelector("a") && get("routing").textContent.includes("nicht eindeutig");
      get("district").value = "";
      get("district").dispatchEvent(new Event("input"));
      get("stepNext").click();
      get("stepNext").click();
      const categoryRequired = get("progress").value === 2 && get("stepError").textContent.includes("Müllart");
      document.querySelector("#categories button").click();
      get("amount").selectedIndex = 1;
      get("stepNext").click();
      get("danger").click();
      get("description").value = "Synthetische Beschreibung";
      get("stepBack").click();
      const dangerAdvice = get("dangerAdvice").textContent.includes("112");
      const retainedCategory = get("category").value === "Wilder Müll" && get("amount").selectedIndex === 1;
      get("stepNext").click();
      get("navInfo").click();
      const infoShown = !get("infoView").hidden && get("infoView").textContent.includes("TrashWatch verfolgt Müll – keine Menschen.");
      get("navMeld").click();
      const retainedDescription = get("progress").value === 3 && get("danger").checked && get("description").value === "Synthetische Beschreibung";
      get("stepNext").click();
      const transfer = new DataTransfer();
      const bytes = Uint8Array.from(atob(${JSON.stringify(input.trim())}), c=>c.charCodeAt(0));
      transfer.items.add(new File([bytes], "synthetisch.jpg", {type:"image/jpeg"}));
      get("photo").files = transfer.files;
      get("photo").dispatchEvent(new Event("change"));
      get("stepBack").click();
      get("stepNext").click();
      const preview = !get("preview").hidden && get("preview").src.startsWith("blob:") && get("photo").files.length === 1;
      get("stepNext").click();
      const review = get("progress").value === 5 && get("review").textContent.includes("Teststraße") &&
        get("review").textContent.includes("Synthetische Beschreibung") && !!get("review").querySelector(".danger-note");
      get("form").requestSubmit();
      await wait(() => !get("success").hidden);
      const number = get("number").textContent;
      get("navMine").click();
      await wait(() => !!get("reportList").querySelector("button"));
      const dangerCard = !!get("reportList").querySelector(".report-danger .danger-note");
      await wait(() => !!get("reportList").querySelector("[aria-label]"));
      get("reportList").querySelector("[aria-label]").click();
      await wait(() => get("photoDialog").open);
      get("closePhoto").click();
      await wait(() => !get("photoDialog").open);
      window.confirm = () => true;
      get("reportList").querySelector("button").click();
      await wait(() => get("mineMsg").textContent.startsWith("Noch keine"));
      return {initial,logo,fits,mineFocus,reportFocus,validation,cannotSkip,link,manualClearedGps,route,contact,postalFilled,conflict,dangerAdvice,review,infoShown,
        categoryRequired,retainedCategory,retainedDescription,preview,number,dangerCard,calls:testCalls};
    })()`);
    assert.equal(state.initial, "");
    assert.equal(state.logo, true);
    assert.equal(state.fits, true);
    assert.equal(state.mineFocus, "mineTitle");
    assert.equal(state.reportFocus, "meldTitle");
    assert.match(state.validation, /Fundort/);
    for (const key of ["cannotSkip", "review", "infoShown", "categoryRequired", "retainedCategory", "retainedDescription", "dangerCard", "postalFilled", "conflict", "dangerAdvice"]) {
      assert.equal(state[key], true, key);
    }
    assert.match(state.link, /49\.45/);
    assert.match(state.route, /SÖR/);
    assert.equal(state.contact, "https://www.nuernberg.de/internet/abfallwirtschaft/wilder_muell.html");
    assert.equal(state.manualClearedGps, true);
    assert.equal(state.preview, true);
    assert.equal(state.number, "TEST-1");
    assert.deepEqual(state.calls.map(call => call.action), ["guest", "reverse-geocode", "insert", "upload", "delete"]);
    assert.equal(state.calls[2].fields.latitude, 49.45);
    assert.equal("suggested_authority" in state.calls[2].fields, false);
    assert.deepEqual(state.calls[3], { action: "upload", type: "image/jpeg", jpeg: true, exif: false });

    await send("Network.enable");
    let offlineUrl = new URL("trashwatch-vorschau.html", root).href;
    const offlineNavigation = await send("Page.navigate", { url:offlineUrl });
    if (offlineNavigation.result?.errorText === "net::ERR_BLOCKED_BY_ADMINISTRATOR") {
      t.diagnostic("Verwaltetes Chromium sperrt file://. Dieselbe eigenständige Datei wird über Loopback getestet.");
      offlineUrl = "http://127.0.0.1:" + server.address().port + "/trashwatch-vorschau.html";
      const fallback = await send("Page.navigate", { url:offlineUrl });
      assert.ok(!fallback.result?.errorText, fallback.result?.errorText);
    } else {
      assert.ok(!offlineNavigation.result?.errorText, offlineNavigation.result?.errorText);
    }
    for (let attempt = 0; attempt < 60; attempt++) {
      if (await evaluate('location.href === ' + JSON.stringify(offlineUrl) + ' && document.querySelector("#previewHint")?.hidden === false')) break;
      await delay(50);
    }
    assert.equal(await evaluate("location.href"), offlineUrl);
    const offline = await evaluate(`(async () => {
      const get = id => document.getElementById(id);
      const wait = async predicate => {
        for (let i = 0; i < 80 && !predicate(); i++) await new Promise(resolve => setTimeout(resolve, 25));
        if (!predicate()) throw Error("Vorschauzustand nicht erreicht");
      };
      get("openNature").click();
      const nature = !get("natureView").hidden && get("natureView").textContent.includes("Geplant");
      get("natureBack").click();
      get("startReport").click();
      get("gps").click();
      get("reverse").click();
      await wait(() => get("address").value.includes("Beispielweg"));
      const noExternalMap = get("mapLink").hidden && !get("mapLink").hasAttribute("href");
      get("stepNext").click();
      document.querySelector("#categories button").click();
      get("stepNext").click();
      get("danger").click();
      get("stepNext").click();
      const syntheticPhotoOnly = get("photo").hidden && !document.querySelector('label[for="photo"]');
      get("demoPhoto").click();
      await wait(() => !get("preview").hidden);
      get("stepNext").click();
      get("send").click();
      await wait(() => !get("success").hidden);
      get("navMine").click();
      await wait(() => !!get("reportList").querySelector("img"));
      const listed = get("reportList").textContent.includes("DEMO-1") &&
        get("reportList").querySelector("img").src.startsWith("blob:");
      return { nature, noExternalMap, syntheticPhotoOnly, listed };
    })()`);
    assert.deepEqual(offline, { nature:true, noExternalMap:true, syntheticPhotoOnly:true, listed:true });
    for (const width of [320, 360, 390]) {
      await send("Emulation.setDeviceMetricsOverride", { width, height:640, mobile:true, deviceScaleFactor:2 });
      const practical = await evaluate(`(async () => {
        const get = id => document.getElementById(id);
        const set = (id, value, event = "input") => {
          get(id).value = value;
          get(id).dispatchEvent(new Event(event));
        };
        const fit = () => document.documentElement.scrollWidth <= innerWidth &&
          get("wizardActions").getBoundingClientRect().bottom <= get("navMeld").getBoundingClientRect().top + 8;
        const cases = [
          ["Nürnberg", "90402", "", "public", "Hausmüll", false, "ASN"],
          ["Nürnberg", "90402", "", "public", "Sperrmüll", false, "ASN"],
          ["Nürnberg", "90403", "", "park", "Wilder Müll", false, "SÖR"],
          ["Nürnberg", "90402", "", "public", "Gefahrstoffe", true, "Bei akuter Gefahr 112"],
          ["Bamberg", "96047", "", "public", "Plastik", false, "noch keine Meldestelle"],
          ["Nürnberg", "90402", "Nürnberger Land", "public", "Wilder Müll", false, "nicht eindeutig"],
          ["Nürnberg", "90402", "", "public", "Wilder Müll", false, "ASN", true],
          ["Fürth", "90762", "", "park", "Hausmüll", false, "Stadt Fürth – Mängelmelder"],
          ["Erlangen", "91052", "", "forest", "Gefahrstoffe", false, "Amt für Umweltschutz"],
          ["Schwabach", "91126", "", "public", "Plastik", false, "Stadt Schwabach – Mängelmelder"],
          ["Lauf an der Pegnitz", "91207", "Nürnberger Land", "forest", "Bauschutt", false, "Landratsamt Nürnberger Land"],
          ["Zirndorf", "90513", "Fürth", "private", "Wilder Müll", false, "Landratsamt Fürth"],
          ["Herzogenaurach", "91074", "Erlangen-Höchstadt", "forest", "Wilder Müll", false, "Landratsamt Erlangen-Höchstadt"],
        ];
        get("navMeld").click();
        get("newReport").click();
        return cases.map(([city, postal, district, place, category, danger, expected, deny]) => {
          if (deny) get("demoDenyGps").click();
          const denied = !deny || (get("loc").textContent.includes("Standortfreigabe verweigert") && get("reverse").hidden);
          set("address", "Synthetischer Fundort");
          set("city", city);
          set("postalCode", postal);
          set("district", district);
          set("placeType", place, "change");
          const fundortFits = fit();
          get("stepNext").click();
          set("category", category, "change");
          get("stepNext").click();
          get("danger").checked = danger;
          get("danger").dispatchEvent(new Event("change"));
          get("stepNext").click();
          get("stepNext").click();
          const review = get("review").textContent;
          const passed = denied && fundortFits && fit() && get("progress").value === 5 &&
            review.includes(expected) && !get("review").querySelector("a") &&
            (!/112|eindeutig|keine Meldestelle/.test(expected) || !/ASN|SÖR|Umweltamt/.test(review));
          for (let i = 0; i < 4; i++) get("stepBack").click();
          return passed;
        });
      })()`);
      assert.deepEqual(practical, Array(13).fill(true), "Praxisszenarien bei " + width + " CSS-Pixeln");
    }
    assert.equal(networkUrls.filter(url => /^https?:/.test(url) && url !== offlineUrl).length, 0, "Offline-Vorschau darf keine Netzwerkanfragen senden.");
    if (process.env.TRASHWATCH_BETA_STACK) {
      const betaUrl = "http://127.0.0.1:" + server.address().port + "/beta/index.html";
      await send("Page.navigate", { url:betaUrl });
      for (let attempt = 0; attempt < 60; attempt++) {
        if (await evaluate('document.querySelector("#betaSubmit")?.disabled === false')) break;
        await delay(50);
      }
      const result = await evaluate(`(async () => {
        const get = id => document.getElementById(id);
        const initial = get("betaShell").hidden && !get("betaGate").hidden;
        const login = async email => {
          get("betaEmail").value = email;
          get("betaPassword").value = "synthetisch";
          get("betaLogin").requestSubmit();
          for (let attempt = 0; attempt < 50 && get("betaSubmit").disabled; attempt++) {
            await new Promise(resolve => setTimeout(resolve, 20));
          }
        };
        await login("denied@example.test");
        const denied = get("betaShell").hidden && get("betaStatus").textContent.includes("nicht freigeschaltet");
        await login("allowed@example.test");
        const authorized = !get("betaShell").hidden && get("betaGate").hidden;
        get("startReport").click();
        Object.defineProperty(navigator, "geolocation", {value:{getCurrentPosition:
          success => success({coords:{latitude:49.45,longitude:11.08}})}});
        get("gps").click();
        return {initial, denied, authorized, gps: get("loc").textContent.includes("49.45000")};
      })()`);
      assert.deepEqual(result, {initial:true, denied:true, authorized:true, gps:true});
    }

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
