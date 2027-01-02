// opens nothing itself: talks to a running Blackwall, clicks the cloakz button and takes pictures
const fs = require("fs");
(async () => {
  let t; for (let i = 0; i < 40 && !t; i++) { try { t = (await (await fetch("http://127.0.0.1:9333/json")).json()).find(x => x.type === "page" && /index\.html/.test(x.url)); } catch {} if (!t) await new Promise(r => setTimeout(r, 1000)); }
  if (!t) { let l = "no answer"; try { l = (await (await fetch("http://127.0.0.1:9333/json")).json()).map(x => x.type + " " + x.url.slice(0, 120)).join(" ; "); } catch (e) { l = String(e.cause || e); } throw new Error("Error no window: " + l); }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r); let id = 0; const wait = {};
  ws.onmessage = m => { const d = JSON.parse(m.data); if (wait[d.id]) wait[d.id](d.result || d.error); };
  const send = (method, params = {}) => new Promise(r => { const i = ++id; wait[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async e => { const r = await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); return r.result ? r.result.value : JSON.stringify(r); };
  const shot = async f => { const r = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(f, Buffer.from(r.data, "base64")); };
  await new Promise(r => setTimeout(r, 4000));
  const state = `JSON.stringify({ ver: document.querySelector("#verT")?.textContent, button: !!document.querySelector("#bCloakz"), crow: !!document.querySelector("#bRedcrow"), icon: document.querySelector("#bCloakz img")?.naturalWidth, fallback: document.querySelector("#bCloakz")?.classList.contains("nofile"), tabs: [...document.querySelectorAll("#tabs .tab")].map(e => e.className + "|" + e.title) })`;
  console.log("before", await ev(state)); await shot("shot1.png");
  await ev(`document.querySelector("#bCloakz").click()`); await new Promise(r => setTimeout(r, 9000));
  console.log("after click", await ev(state)); await shot("shot2.png"); process.exit(0);
})().catch(e => { console.error("FAIL", e); process.exit(1); });
