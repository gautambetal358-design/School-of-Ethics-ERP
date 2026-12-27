import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ClerkProvider } from "@clerk/react";

// Brand Clerk here once: it styles sign-in, sign-up and the user menu.
const appearance = { variables: { colorPrimary: "#1583d8", borderRadius: "10px", fontFamily: "'Plus Jakarta Sans', sans-serif" } };

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;

// Starts Clerk from the backend's runtime config, so deploy's live keys need no rebuild.
// Must render inside <BrowserRouter> so Clerk navigates without reloading.
export default function ClerkAuthProvider({ children }) {
  const navigate = useNavigate();
  const [config, setConfig] = useState(null);
  const [unavailable, setUnavailable] = useState(false);

  // Cache the public Clerk runtime config so an already signed-in device can reopen offline.
  useEffect(() => {
    let cancelled = false;
    const cacheKey = "soe-clerk-runtime-config";
    const readCachedConfig = () => {
      try {
        const cached = JSON.parse(window.localStorage.getItem(cacheKey) || "null");
        return cached?.enabled && cached?.publishable_key ? cached : null;
      } catch {
        return null;
      }
    };
    const load = async (attempt = 0) => {
      if (!navigator.onLine) {
        const cached = readCachedConfig();
        if (cached) return cancelled || setConfig(cached);
      }
      try {
        const response = await fetch(`${BACKEND_URL}/api/clerk/config`);
        if (!response.ok) throw new Error("Clerk config request failed");
        const cfg = await response.json();
        if (cfg.enabled) {
          try { window.localStorage.setItem(cacheKey, JSON.stringify(cfg)); } catch {}
          return cancelled || setConfig(cfg);
        }
      } catch {}
      if (cancelled) return;
      const cached = readCachedConfig();
      if (cached && (!navigator.onLine || attempt >= 20)) return setConfig(cached);
      if (attempt >= 20) return setUnavailable(true);
      setTimeout(() => load(attempt + 1), 1500);
    };
    load();
    return () => { cancelled = true; };
  }, []);

  if (unavailable) return <p style={{ padding: 24 }}>Sign-in is unavailable right now. Refresh the page to try again.</p>;
  if (!config) return null;
  return (
    <ClerkProvider
      publishableKey={config.publishable_key}
      proxyUrl={config.proxy_url || undefined}
      appearance={appearance}
      routerPush={(to) => navigate(to)}
      routerReplace={(to) => navigate(to, { replace: true })}
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      signInFallbackRedirectUrl="/"
      signUpFallbackRedirectUrl="/"
      afterSignOutUrl="/"
    >
      {children}
    </ClerkProvider>
  );
}
