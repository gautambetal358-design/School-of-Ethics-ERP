import { useEffect, useState } from "react";
import { Smartphone } from "lucide-react";

const standalone = () => window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(window.navigator.userAgent);

// "Install App" button: Android/desktop Chrome get the install prompt; iPhone shows the Add to Home Screen steps.
export function InstallButton({ className = "erp-install" }) {
  const [ready, setReady] = useState(Boolean(window.__installPrompt));
  const [help, setHelp] = useState(false);
  useEffect(() => {
    const on = () => setReady(true);
    const done = () => { window.__installPrompt = null; setReady(false); };
    window.addEventListener("install-ready", on);
    window.addEventListener("appinstalled", done);
    return () => { window.removeEventListener("install-ready", on); window.removeEventListener("appinstalled", done); };
  }, []);
  if (standalone() || (!ready && !isIos())) return null;
  const install = async () => {
    if (!window.__installPrompt) return setHelp(!help);
    window.__installPrompt.prompt();
    await window.__installPrompt.userChoice;
    window.__installPrompt = null;
    setReady(false);
  };
  return (
    <>
      <button type="button" className={className} onClick={install} data-testid="install-app-button"><Smartphone size={16} /> Install App</button>
      {help && <p className="erp-install-help" data-testid="install-ios-help">On iPhone: open this page in Safari, tap the Share button, then “Add to Home Screen”.</p>}
    </>
  );
}
