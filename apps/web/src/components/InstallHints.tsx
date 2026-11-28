"use client";

import { useEffect, useState } from "react";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export function InstallHints({ appName = "LodgeWare" }: { appName?: string } = {}) {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(
    null,
  );
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    setInstalled(
      window.matchMedia("(display-mode: standalone)").matches ||
        // @ts-expect-error iOS Safari
        Boolean(navigator.standalone),
    );

    const onBip = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onBip);
    return () => window.removeEventListener("beforeinstallprompt", onBip);
  }, []);

  async function install() {
    if (!deferred) return;
    await deferred.prompt();
    await deferred.userChoice;
    setDeferred(null);
  }

  if (installed) {
    return (
      <div className="flash">
        You&apos;re already running the installed app. Nice.
      </div>
    );
  }

  return (
    <div className="list">
      {deferred ? (
        <button type="button" className="btn-submit btn-block" onClick={install}>
          Install {appName}
        </button>
      ) : null}

      <article className="card">
        <h2>iPhone or iPad (Safari)</h2>
        <ol className="install-steps">
          <li>Tap the Share button (the square with an arrow).</li>
          <li>Scroll down and tap Add to Home Screen.</li>
          <li>Tap Add.</li>
        </ol>
      </article>

      <article className="card">
        <h2>iPhone or iPad (Firefox)</h2>
        <ol className="install-steps">
          <li>Tap the Share button (in the address bar or the ☰ menu).</li>
          <li>Tap Add to Home Screen, then Add.</li>
        </ol>
      </article>

      <article className="card">
        <h2>Android (Chrome)</h2>
        <ol className="install-steps">
          <li>Tap the ⋮ menu.</li>
          <li>Tap Install app or Add to Home screen.</li>
        </ol>
      </article>

      <article className="card">
        <h2>Android (Firefox)</h2>
        <ol className="install-steps">
          <li>Tap the ⋮ menu.</li>
          <li>
            Tap Add app to Home screen (on some versions it&apos;s Install or
            Add to Home screen).
          </li>
          <li>Tap Add to confirm.</li>
        </ol>
      </article>

      <article className="card">
        <h2>Computer (Chrome or Edge)</h2>
        <p>
          Click the install icon at the right end of the address bar
          {deferred ? ", or use the button above" : ""}.
        </p>
      </article>

      <article className="card">
        <h2>Computer (Firefox)</h2>
        <ol className="install-steps">
          <li>
            On Windows, newer versions of Firefox show an Add to taskbar icon at
            the right end of the address bar. Click it to open this site in its
            own window.
          </li>
          <li>
            If you don&apos;t see that icon (Mac, Linux, or older versions),
            Firefox doesn&apos;t install websites as apps. Bookmark the page
            (Ctrl+D, or ⌘D on Mac), or right-click its tab and choose Pin Tab.
          </li>
        </ol>
      </article>

      <article className="card">
        <h2>Computer (Safari on Mac)</h2>
        <p>On macOS Sonoma or later, choose File › Add to Dock.</p>
      </article>
    </div>
  );
}
