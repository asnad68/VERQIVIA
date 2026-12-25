(() => {
  "use strict";

  const registerScript = document.querySelector('script[src="./assets/pwa-register.js"]');
  const scriptUrl = registerScript ? registerScript.src : new URL("./assets/pwa-register.js", window.location.href).href;
  const appBase = new URL("../", scriptUrl);
  const serviceWorkerUrl = new URL("service-worker.js", appBase);

  if ("serviceWorker" in navigator && window.location.protocol === "https:") {
    navigator.serviceWorker.register(serviceWorkerUrl.href, { scope: appBase.pathname })
      .catch((error) => {
        console.warn("VERQIVIA offline shell registration was not available.", error);
      });
  }

  // Accessibility and navigation shared by every public page.
  const mainContent = document.querySelector("main");
  if (mainContent && !mainContent.id) mainContent.id = "main-content";
  if (mainContent && !document.querySelector(".skip-link")) {
    const skipLink = document.createElement("a");
    skipLink.className = "skip-link";
    skipLink.href = "#main-content";
    skipLink.textContent = "Skip to main content";
    document.body.insertBefore(skipLink, document.body.firstChild);
  }
  const primaryNav = document.querySelector(".topbar nav");
  if (primaryNav) {
    const addNavLink = (href, label) => {
      if (primaryNav.querySelector('a[href="' + href + '"]')) return;
      const link = document.createElement("a");
      link.href = href;
      link.textContent = label;
      primaryNav.appendChild(link);
    };
    addNavLink("./support.html", "Support");
    addNavLink("./status.html", "Status");
  } else if (mainContent && !mainContent.querySelector(".utility-links")) {
    const links = document.createElement("p");
    links.className = "utility-links";
    links.innerHTML = '<a href="./status.html">Service status</a> · <a href="./support.html">Support VERQIVIA</a>';
    mainContent.appendChild(links);
  }

  const pathname = window.location.pathname;
  const isHome = /\/(?:index\.html)?$/.test(pathname);
  const isVerify = /\/verify\.html$/.test(pathname);
  if (!isHome && !isVerify) return;
  if (window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true) return;

  const header = document.querySelector(".topbar");
  if (!header) return;

  const userAgent = navigator.userAgent || "";
  const isAppleMobile = /iPhone|iPad|iPod/i.test(userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(userAgent);
  const platform = isAppleMobile ? "iphone" : isAndroid ? "android" : "generic";

  const icons = {
    android: '<svg class="pwa-platform-icon pwa-android-icon" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="M14.2 8.6 10.8 3.8a1.2 1.2 0 0 1 2-1.4l3.6 5.1a18 18 0 0 1 15.2 0l3.6-5.1a1.2 1.2 0 0 1 2 1.4l-3.4 4.8A16.5 16.5 0 0 1 43 23H5A16.5 16.5 0 0 1 14.2 8.6Z"/><rect x="5" y="25" width="38" height="13" rx="6.5"/><rect x="11" y="36" width="5" height="9" rx="2.5"/><rect x="32" y="36" width="5" height="9" rx="2.5"/><circle cx="16" cy="16" r="1.7" fill="#171717"/><circle cx="32" cy="16" r="1.7" fill="#171717"/></svg>',
    iphone: '<svg class="pwa-platform-icon pwa-iphone-icon" viewBox="0 0 40 48" aria-hidden="true" focusable="false"><rect x="5" y="2" width="30" height="44" rx="6" fill="none" stroke="currentColor" stroke-width="2.7"/><path d="M15 7h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="20" cy="40" r="1.5" fill="currentColor"/></svg>',
    generic: '<svg class="pwa-platform-icon pwa-generic-icon" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="M24 3 45 24 24 45 3 24Z" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linejoin="round"/><path d="m24 17 7 7-7 7-7-7Z" fill="currentColor"/></svg>'
  };

  const copy = {
    iphone: {
      title: "Add VERQIVIA to iPhone",
      subtitle: "Keep business verification one tap away.",
      button: "Show install steps"
    },
    android: {
      title: "Install VERQIVIA on Android",
      subtitle: "Add a shortcut to your home screen.",
      button: "Install app"
    },
    generic: {
      title: "Install VERQIVIA",
      subtitle: "Open your verification workspace from your home screen.",
      button: "Install app"
    }
  }[platform];

  let deferredInstallPrompt = null;
  const wrap = document.createElement("section");
  wrap.className = "pwa-install-wrap pwa-platform-" + platform;
  wrap.setAttribute("aria-label", "Install VERQIVIA");

  const brand = document.createElement("div");
  brand.className = "pwa-install-brand";
  brand.innerHTML =
    '<span class="pwa-platform-badge">' + icons[platform] + '</span>' +
    '<span class="pwa-install-copy"><strong class="pwa-install-title"></strong>' +
    '<span class="pwa-install-subtitle"></span></span>';

  const title = brand.querySelector(".pwa-install-title");
  const subtitle = brand.querySelector(".pwa-install-subtitle");
  title.textContent = copy.title;
  subtitle.textContent = copy.subtitle;

  const actions = document.createElement("div");
  actions.className = "pwa-install-actions";

  const button = document.createElement("button");
  button.type = "button";
  button.className = "pwa-install-button";
  button.textContent = copy.button;
  actions.append(button);

  const note = document.createElement("p");
  note.className = "pwa-install-note";
  note.setAttribute("role", "status");
  note.setAttribute("aria-live", "polite");
  note.hidden = true;

  wrap.append(brand, actions, note);
  header.insertAdjacentElement("afterend", wrap);

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
  });

  window.addEventListener("appinstalled", () => {
    title.textContent = "VERQIVIA is installed";
    button.textContent = "Installed";
    button.disabled = true;
    note.textContent = "VERQIVIA has been added to your device.";
    note.hidden = false;
  });

  button.addEventListener("click", async () => {
    if (platform === "iphone") {
      note.textContent = "On iPhone or iPad: open this page in Safari, tap Share, then choose Add to Home Screen. Menu wording may vary.";
      note.hidden = false;
      return;
    }

    if (!deferredInstallPrompt) {
      note.textContent = platform === "android"
        ? "Open this page in Chrome, tap the browser menu, then choose Install app or Add to Home Screen."
        : "Open your browser menu and look for Install app or Add to Home Screen. Availability depends on your browser.";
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
