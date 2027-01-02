const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("sb", {
  min: () => ipcRenderer.send("win:min"), max: () => ipcRenderer.send("win:max"), close: () => ipcRenderer.send("win:close"), full: on => ipcRenderer.send("win:full", on),
  newWindow: (url, x, y) => ipcRenderer.send("win:new", { url, x, y }),
  claimTab: tok => ipcRenderer.send("tab:claim", tok), onTabClaimed: cb => ipcRenderer.on("tab:claimed", (_e, tok) => cb(tok)),
  onWin: cb => ipcRenderer.on("win:state", (_e, s) => cb(s)),
  suggest: q => ipcRenderer.invoke("suggest:get", q),
  translate: list => ipcRenderer.invoke("tr:run", list),
  cfg: () => ipcRenderer.invoke("cfg:get"), setCfg: o => ipcRenderer.invoke("cfg:set", o),
  adCount: id => ipcRenderer.invoke("ad:count", id),
  adInfo: () => ipcRenderer.invoke("ad:info"),
  onBlocked: cb => ipcRenderer.on("web:blocked", (_e, d) => cb(d)),
  onOpen: cb => ipcRenderer.on("web:open", (_e, d) => cb(d)),
  onPerm: cb => ipcRenderer.on("perm:ask", (_e, d) => cb(d)), permAnswer: a => ipcRenderer.invoke("perm:answer", a),
  siteGet: u => ipcRenderer.invoke("site:get", u), siteSet: o => ipcRenderer.invoke("site:set", o), siteClear: u => ipcRenderer.invoke("site:clear", u),
  onPopup: cb => ipcRenderer.on("web:popup", (_e, d) => cb(d)),
  onKey: cb => ipcRenderer.on("web:key", (_e, k) => cb(k)),
  onDl: cb => ipcRenderer.on("dl:update", (_e, d) => cb(d)),
  dlOpen: f => ipcRenderer.invoke("dl:open", f), dlShow: f => ipcRenderer.invoke("dl:show", f), dlFolder: () => ipcRenderer.invoke("dl:folder"),
  clearData: () => ipcRenderer.invoke("data:clear"),
  lock: (id, home) => ipcRenderer.send("tab:lock", id, home),
  freeze: (id, on) => ipcRenderer.invoke("tab:freeze", id, on),
  frameRun: (id, js, gesture) => ipcRenderer.invoke("frame:run", id, js, !!gesture),
  stats: () => ipcRenderer.invoke("stats:get"), ping: u => ipcRenderer.invoke("stats:ping", u), weather: () => ipcRenderer.invoke("wx:get"),
  call: () => ipcRenderer.invoke("call:get"), onCall: cb => ipcRenderer.on("call:state", (_e, s) => cb(s)), callOv: on => ipcRenderer.invoke("call:ov", on),
  batt: () => ipcRenderer.invoke("batt:get"), battRefresh: () => ipcRenderer.invoke("batt:refresh"), battHistory: () => ipcRenderer.invoke("batt:history"),
  battBrand: b => ipcRenderer.invoke("batt:brand", b), battAlert: on => ipcRenderer.invoke("batt:alert", on), onBatt: cb => ipcRenderer.on("batt:state", (_e, s) => cb(s)),
  importBookmarks: which => ipcRenderer.invoke("import:bookmarks", which),
  thumb: d => ipcRenderer.send("thumb:tab", d), onThumb: cb => ipcRenderer.on("thumb:act", (_e, a) => cb(a)),
  external: u => ipcRenderer.send("open-external", u),
  defaultOpen: () => ipcRenderer.invoke("default:open"), isDefault: () => ipcRenderer.invoke("default:is"), startUrl: () => ipcRenderer.invoke("start:url"),
  updGet: () => ipcRenderer.invoke("upd:get"), updCheck: () => ipcRenderer.invoke("upd:check"), restart: () => ipcRenderer.send("app:restart")
});

// Chrome extensions (Dec 10 2026): tab focus for chrome.tabs, the installed list, and the toolbar buttons (<browser-action-list>)
contextBridge.exposeInMainWorld("bwx", {
  active: id => ipcRenderer.send("ext:active", id), list: () => ipcRenderer.invoke("ext:list"), remove: id => ipcRenderer.invoke("ext:remove", id),
  onSelect: cb => ipcRenderer.on("ext:select", (_e, id) => cb(id)), onClose: cb => ipcRenderer.on("ext:close", (_e, id) => cb(id))
});
// electron-chrome-extensions/browser-action (MIT, Samuel Maddock), bundled here because this preload runs sandboxed
(() => {
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
    get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
  }) : x)(function(x) {
    if (typeof require !== "undefined") return require.apply(this, arguments);
    throw Error('Dynamic require of "' + x + '" is not supported');
  });
  var __commonJS = (cb, mod) => function __require2() {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  };

  // node_modules/electron-chrome-extensions/dist/cjs/browser-action.js
  var require_browser_action = __commonJS({
    "node_modules/electron-chrome-extensions/dist/cjs/browser-action.js"(exports, module) {
      "use strict";
      var __defProp = Object.defineProperty;
      var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
      var __getOwnPropNames2 = Object.getOwnPropertyNames;
      var __hasOwnProp = Object.prototype.hasOwnProperty;
      var __export = (target, all) => {
        for (var name in all)
          __defProp(target, name, { get: all[name], enumerable: true });
      };
      var __copyProps = (to, from, except, desc) => {
        if (from && typeof from === "object" || typeof from === "function") {
          for (let key of __getOwnPropNames2(from))
            if (!__hasOwnProp.call(to, key) && key !== except)
              __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
        }
        return to;
      };
      var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
      var browser_action_exports = {};
      __export(browser_action_exports, {
        injectBrowserAction: () => injectBrowserAction2
      });
      module.exports = __toCommonJS(browser_action_exports);
      var import_electron = __require("electron");
      var injectBrowserAction2 = () => {
        const actionMap = /* @__PURE__ */ new Map();
        const observerCounts = /* @__PURE__ */ new Map();
        const internalEmitter = process;
        const invoke = (name, partition, ...args) => {
          return import_electron.ipcRenderer.invoke("crx-msg-remote", partition, name, ...args);
        };
        const __browserAction__ = {
          addEventListener(name, listener) {
            internalEmitter.addListener(`-actions-${name}`, listener);
          },
          removeEventListener(name, listener) {
            internalEmitter.removeListener(`-actions-${name}`, listener);
          },
          getAction(extensionId) {
            return actionMap.get(extensionId);
          },
          async getState(partition) {
            const state = await invoke("browserAction.getState", partition);
            for (const action of state.actions) {
              actionMap.set(action.id, action);
            }
            queueMicrotask(() => internalEmitter.emit("-actions-update", state));
            return state;
          },
          activate: (partition, details) => {
            return invoke("browserAction.activate", partition, details);
          },
          addObserver(partition) {
            let count = observerCounts.has(partition) ? observerCounts.get(partition) : 0;
            count = count + 1;
            observerCounts.set(partition, count);
            if (count === 1) {
              invoke("browserAction.addObserver", partition);
            }
          },
          removeObserver(partition) {
            let count = observerCounts.has(partition) ? observerCounts.get(partition) : 0;
            count = Math.max(count - 1, 0);
            observerCounts.set(partition, count);
            if (count === 0) {
              invoke("browserAction.removeObserver", partition);
              observerCounts.delete(partition);
            }
          }
        };
        import_electron.ipcRenderer.on("browserAction.update", () => {
          for (const partition of observerCounts.keys()) {
            __browserAction__.getState(partition);
          }
        });
        function mainWorldScript() {
          const DEFAULT_PARTITION = "_self";
          const browserAction = globalThis.browserAction || __browserAction__;
          class BrowserActionElement extends HTMLButtonElement {
            get id() {
              return this.getAttribute("id") || "";
            }
            set id(id) {
              this.setAttribute("id", id);
            }
            get tab() {
              const tabId = parseInt(this.getAttribute("tab") || "", 10);
              return typeof tabId === "number" && !isNaN(tabId) ? tabId : -1;
            }
            set tab(tab) {
              this.setAttribute("tab", `${tab}`);
            }
            get partition() {
              return this.getAttribute("partition");
            }
            set partition(partition) {
              if (partition) {
                this.setAttribute("partition", partition);
              } else {
                this.removeAttribute("partition");
              }
            }
            get alignment() {
              return this.getAttribute("alignment") || "";
            }
            set alignment(alignment) {
              this.setAttribute("alignment", alignment);
            }
            static get observedAttributes() {
              return ["id", "tab", "partition", "alignment"];
            }
            constructor() {
              super();
              this.addEventListener("click", this.onClick.bind(this));
              this.addEventListener("contextmenu", this.onContextMenu.bind(this));
            }
            connectedCallback() {
              if (this.isConnected) {
                this.update();
              }
            }
            disconnectedCallback() {
              if (this.updateId) {
                cancelAnimationFrame(this.updateId);
                this.updateId = void 0;
              }
              if (this.pendingIcon) {
                this.pendingIcon = void 0;
              }
            }
            attributeChangedCallback() {
              if (this.isConnected) {
                this.update();
              }
            }
            activate(event) {
              const rect = this.getBoundingClientRect();
              browserAction.activate(this.partition || DEFAULT_PARTITION, {
                eventType: event.type,
                extensionId: this.id,
                tabId: this.tab,
                alignment: this.alignment,
                anchorRect: {
                  x: rect.left,
                  y: rect.top,
                  width: rect.width,
                  height: rect.height
                }
              });
            }
            onClick(event) {
              this.activate(event);
            }
            onContextMenu(event) {
              event.stopImmediatePropagation();
              event.preventDefault();
              this.activate(event);
            }
            getBadge() {
              let badge = this.badge;
              if (!badge) {
                this.badge = badge = document.createElement("div");
                badge.className = "badge";
                badge.part = "badge";
                this.appendChild(badge);
              }
              return badge;
            }
            update() {
              if (this.updateId) return;
              this.updateId = requestAnimationFrame(this.updateCallback.bind(this));
            }
            updateIcon(info) {
              const iconSize = 32;
              const resizeType = 2;
              const searchParams = new URLSearchParams({
                tabId: `${this.tab}`,
                partition: `${this.partition || DEFAULT_PARTITION}`
              });
              if (info.iconModified) {
                searchParams.append("t", info.iconModified);
              }
              const iconUrl = `crx://extension-icon/${this.id}/${iconSize}/${resizeType}?${searchParams.toString()}`;
              const bgImage = `url(${iconUrl})`;
              if (this.pendingIcon) {
                this.pendingIcon.onload = this.pendingIcon.onerror = () => {
                };
                this.pendingIcon = void 0;
              }
              const img = this.pendingIcon = new Image();
              img.onerror = () => {
                if (this.isConnected) {
                  this.classList.toggle("no-icon", true);
                  if (this.title) {
                    this.dataset.letter = this.title.charAt(0);
                  }
                  this.pendingIcon = void 0;
                }
              };
              img.onload = () => {
                if (this.isConnected) {
                  this.classList.toggle("no-icon", false);
                  this.style.backgroundImage = bgImage;
                  this.pendingIcon = void 0;
                }
              };
              img.src = iconUrl;
            }
            updateCallback() {
              this.updateId = void 0;
              const action = browserAction.getAction(this.id);
              const activeTabId = this.tab;
              const tabInfo = activeTabId > -1 ? action.tabs[activeTabId] : {};
              const info = { ...tabInfo, ...action };
              this.title = typeof info.title === "string" ? info.title : "";
              this.updateIcon(info);
              if (info.text) {
                const badge = this.getBadge();
                badge.textContent = info.text;
                badge.style.color = "#fff";
                badge.style.backgroundColor = info.color;
              } else if (this.badge) {
                this.badge.remove();
                this.badge = void 0;
              }
            }
          }
          customElements.define("browser-action", BrowserActionElement, { extends: "button" });
          class BrowserActionListElement extends HTMLElement {
            constructor() {
              super();
              this.observing = false;
              this.fetchState = async () => {
                try {
                  await browserAction.getState(this.partition || DEFAULT_PARTITION);
                } catch {
                  console.error(
                    `browser-action-list failed to update [tab: ${this.tab}, partition: '${this.partition}']`
                  );
                }
              };
              this.update = (state) => {
                const tabId = typeof this.tab === "number" && this.tab >= 0 ? this.tab : state.activeTabId || -1;
                for (const action of state.actions) {
                  let browserActionNode = this.shadowRoot?.querySelector(
                    `[id=${action.id}]`
                  );
                  if (!browserActionNode) {
                    const node = document.createElement("button", {
                      is: "browser-action"
                    });
                    node.id = action.id;
                    node.className = "action";
                    node.alignment = this.alignment;
                    node.part = "action";
                    browserActionNode = node;
                    this.shadowRoot?.appendChild(browserActionNode);
                  }
                  if (this.partition) browserActionNode.partition = this.partition;
                  if (this.alignment) browserActionNode.alignment = this.alignment;
                  browserActionNode.tab = tabId;
                }
                const actionNodes = Array.from(
                  this.shadowRoot?.querySelectorAll(".action")
                );
                for (const actionNode of actionNodes) {
                  if (!state.actions.some((action) => action.id === actionNode.id)) {
                    actionNode.remove();
                  }
                }
              };
              const shadowRoot = this.attachShadow({ mode: "open" });
              const style = document.createElement("style");
              style.textContent = `
:host {
  display: flex;
  flex-direction: row;
  gap: 5px;
}

.action {
  width: 28px;
  height: 28px;
  background-color: transparent;
  background-position: center;
  background-repeat: no-repeat;
  background-size: 70%;
  border: none;
  border-radius: 4px;
  padding: 0;
  position: relative;
  outline: none;
}

.action:hover {
  background-color: var(--browser-action-hover-bg, rgba(255, 255, 255, 0.3));
}

.action.no-icon::after {
  content: attr(data-letter);
  text-transform: uppercase;
  font-size: .7rem;
  background-color: #757575;
  color: white;
  border-radius: 4px;
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 80%;
  height: 80%;
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
}

.badge {
  box-shadow: 0px 0px 1px 1px var(--browser-action-badge-outline, #444);
  box-sizing: border-box;
  max-width: 100%;
  height: 12px;
  padding: 0 2px;
  border-radius: 2px;
  position: absolute;
  bottom: 1px;
  right: 0;
  pointer-events: none;
  line-height: 1.5;
  font-size: 9px;
  font-weight: 400;
  overflow: hidden;
  white-space: nowrap;
}`;
              shadowRoot.appendChild(style);
            }
            get tab() {
              const tabId = parseInt(this.getAttribute("tab") || "", 10);
              return typeof tabId === "number" && !isNaN(tabId) ? tabId : null;
            }
            set tab(tab) {
              if (typeof tab === "number") {
                this.setAttribute("tab", `${tab}`);
              } else {
                this.removeAttribute("tab");
              }
            }
            get partition() {
              return this.getAttribute("partition");
            }
            set partition(partition) {
              if (partition) {
                this.setAttribute("partition", partition);
              } else {
                this.removeAttribute("partition");
              }
            }
            get alignment() {
              return this.getAttribute("alignment") || "";
            }
            set alignment(alignment) {
              this.setAttribute("alignment", alignment);
            }
            static get observedAttributes() {
              return ["tab", "partition", "alignment"];
            }
            connectedCallback() {
              if (this.isConnected) {
                this.startObserving();
                this.fetchState();
              }
            }
            disconnectedCallback() {
              this.stopObserving();
            }
            attributeChangedCallback(name, oldValue, newValue) {
              if (oldValue === newValue) return;
              if (this.isConnected) {
                this.fetchState();
              }
            }
            startObserving() {
              if (this.observing) return;
              browserAction.addEventListener("update", this.update);
              browserAction.addObserver(this.partition || DEFAULT_PARTITION);
              this.observing = true;
            }
            stopObserving() {
              if (!this.observing) return;
              browserAction.removeEventListener("update", this.update);
              browserAction.removeObserver(this.partition || DEFAULT_PARTITION);
              this.observing = false;
            }
          }
          customElements.define("browser-action-list", BrowserActionListElement);
        }
        if (process.contextIsolated) {
          import_electron.contextBridge.exposeInMainWorld("browserAction", __browserAction__);
          if ("executeInMainWorld" in import_electron.contextBridge) {
            import_electron.contextBridge.executeInMainWorld({
              func: mainWorldScript
            });
          } else {
            import_electron.webFrame.executeJavaScript(`(${mainWorldScript}());`);
          }
        } else {
          mainWorldScript();
        }
      };
    }
  });

  // ba-entry.js
  var { injectBrowserAction } = require_browser_action();
  try {
    if (/^file:/i.test(location.href)) injectBrowserAction();
  } catch (e) {
  }
})();
