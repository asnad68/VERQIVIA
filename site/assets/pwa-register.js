(() => {
  "use strict";

  const registerScript = document.querySelector('script[src="./assets/pwa-register.js"]');
  const scriptUrl = registerScript ? registerScript.src : new URL("./assets/pwa-register.js", window.location.href).href;
  const appBase = new URL("../", scriptUrl);
  const serviceWorkerUrl = new URL("service-worker.js", appBase);

  if ("serviceWorker" in navigator && window.location.protocol === "https:") {
    navigator.serviceWorker.register(serviceWorkerUrl.href, { scope: appBase.pathname })
      .catch((error) => {
        // The website remains usable if a browser or policy blocks service workers.
        console.warn("VERQIVIA offline shell registration was not available.", error);
      });
  }

  const pathname = window.location.pathname;
  const isHome = /\/(?:index\.html)?$/.test(pathname);
  const isVerify = /\/verify\.html$/.test(pathname);
  if (!isHome && !isVerify) return;
  if (window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true) return;

  const header = document.querySelector(".topbar");
  if (!header) return;

  let deferredInstallPrompt = null;
  const wrap = document.createElement("section");
  wrap.className = "pwa-install-wrap";
  wrap.setAttribute("aria-label", "Install VERQIVIA");

  const button = document.createElement("button");
  button.type = "button";
  button.className = "pwa-install-button";
  button.textContent = "Install VERQIVIA";

  const note = document.createElement("p");
  note.className = "pwa-install-note";
  note.setAttribute("role", "status");
  note.setAttribute("aria-live", "polite");
  note.hidden = true;

  wrap.append(button, note);
  header.insertAdjacentElement("afterend", wrap);

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
  });

  window.addEventListener("appinstalled", () => {
    button.textContent = "VERQIVIA installed";
    button.disabled = true;
    note.textContent = "VERQIVIA has been added to your device.";
    note.hidden = false;
  });

  button.addEventListener("click", async () => {
    if (!deferredInstallPrompt) {
      const isAppleMobile = /iPhone|iPad|iPod/i.test(navigator.userAgent);
      note.textContent = isAppleMobile
        ? "On iPhone or iPad, open this page in Safari, tap Share, then choose Add to Home Screen. Menu wording may vary."
        : "Open your browser menu and look for Install app or Add to Home Screen. Installation is available only in supported browsers.";
      note.hidden = false;
      return;
    }

    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    if (choice && choice.outcome === "accepted") {
      note.textContent = "The browser accepted the installation request. Check your home screen or app list.";
    } else {
      note.textContent = "Installation was not completed. You can try again from your browser menu.";
    }
    note.hidden = false;
  });
})();
