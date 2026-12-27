import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ClerkProvider } from "@clerk/react";
import { hasOfflineAccess, OfflineSessionContext, OfflineUnlock } from "@/components/auth/offlineAccess";

const appearance = { variables: { colorPrimary: "#1583d8", borderRadius: "10px", fontFamily: "'Plus Jakarta Sans', sans-serif" } };
const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const CONFIG_KEY = "soe-clerk-runtime-config";

function cachedConfig() {
  try {
    const value = JSON.parse(window.localStorage.getItem(CONFIG_KEY) || "null");
    return value?.enabled && value?.publishable_key ? value : null;
  } catch { return null; }
}

export default function ClerkAuthProvider({ children }) {
  const navigate = useNavigate();
  const [config, setConfig] = useState(() => cachedConfig());
  const [unavailable, setUnavailable] = useState(false);
  const [offlineSession, setOfflineSession] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const load = async (attempt = 0) => {
      if (!navigator.onLine) {
        const cached = cachedConfig();
        if (cached && !cancelled) setConfig(cached);
        return;
      }
      try {
        const response = await fetch(`${BACKEND_URL}/api/clerk/config`);
        if (!response.ok) throw new Error("Clerk config request failed");
        const cfg = await response.json();
        if (cfg.enabled) {
          try { window.localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg)); } catch {}
          if (!cancelled) { setConfig(cfg); setUnavailable(false); }
          return;
        }
      } catch {}
      if (cancelled) return;
      const cached = cachedConfig();
      if (cached && attempt >= 20) { setConfig(cached); return; }
      if (attempt >= 20) { setUnavailable(true); return; }
      window.setTimeout(() => load(attempt + 1), 1500);
    };
    void load();
    const onOnline = () => {
      // Reboot through Clerk once the network is back, so cached offline state cannot authorize online requests.
      if (offlineSession) window.location.reload();
      else void load();
    };
    window.addEventListener("online", onOnline);
    return () => { cancelled = true; window.removeEventListener("online", onOnline); };
  }, [offlineSession]);

  if (!config) {
    if (unavailable) return <p style={{ padding: 24 }}>Sign-in is unavailable right now. Refresh the page to try again.</p>;
    return null;
  }

  const provider = (value, content) => (
    <ClerkProvider publishableKey={config.publishable_key} proxyUrl={config.proxy_url || undefined}
      appearance={appearance} routerPush={(to) => navigate(to)} routerReplace={(to) => navigate(to, { replace: true })}
      signInUrl="/sign-in" signUpUrl="/sign-up" signInFallbackRedirectUrl="/" signUpFallbackRedirectUrl="/" afterSignOutUrl="/">
      <OfflineSessionContext.Provider value={value}>{content}</OfflineSessionContext.Provider>
    </ClerkProvider>
  );

  if (!navigator.onLine) {
    if (!offlineSession) return <OfflineUnlock config={hasOfflineAccess() ? config : null} onUnlock={setOfflineSession} />;
    return provider({ ...offlineSession, lock: () => setOfflineSession(null) }, children);
  }
  return provider(null, children);
}
