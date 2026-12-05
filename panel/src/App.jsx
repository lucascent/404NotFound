import { tr, msg } from './i18n/language.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Backdrop } from './components/Backdrop.jsx';
import { LoginPage } from './login/LoginPage.jsx';
import { captureLogin } from './login/arrival.js';
import { captureShell } from './login/departure.js';
import { Shell } from './shell/Shell.jsx';
import { checkHistory } from './lib/historyActivity.js';
import { checkSession, currentSession, logout } from './lib/ubus.js';
import { read } from './lib/storage.js';
import { mayLeave } from './lib/route.js';
import { useFeedback } from './ui/Feedback.jsx';
import { useMinute, useStored } from './lib/hooks.js';
import { DEFAULT_WALLPAPER, WALLPAPERS, wallpaperById } from './scene/backgrounds.js';
import { OWN_WALLPAPER, useOwnWallpaper } from './scene/ownWallpaper.js';
import { useScene } from './scene/SceneProvider.jsx';
import { frameFor, guessLocation, phaseOf, sunPosition } from './scene/sun.js';
import { DEFAULT_TUNE } from './scene/tuning.js';

const isWallpaper = v => v === OWN_WALLPAPER.id || WALLPAPERS.some(w => w.id === v);
// The picture follows the sun: each minute the sun's position is worked out for the router's
// (guessed) place, and the wallpaper's frame drawn for that sun is shown, crossfading when it
// changes. The backdrop stays mounted from sign-in to the panel, so signing in never reloads it.
export default function App() {
  const scene = useScene();
  const now = useMinute();
  const [wallpaperId, setWallpaper] = useStored(
    'openwrt-panel.wallpaper',
    () => DEFAULT_WALLPAPER,
    isWallpaper,
  );
  // The user's own picture comes out of this browser's storage a moment after the page starts.
  // Until it has, nothing is shown in its place; if it is no longer there, the default is.
  const own = useOwnWallpaper();
  const wantsOwn = wallpaperId === OWN_WALLPAPER.id;
  const wallpaper = !wantsOwn ? wallpaperById(wallpaperId) : own === null ? wallpaperById(DEFAULT_WALLPAPER) : OWN_WALLPAPER;
  const sun = useMemo(() => {
    const { lat, lon } = guessLocation(now);
    return sunPosition(now, lat, lon);
  }, [now]);
  const background = wallpaper === OWN_WALLPAPER ? own?.id : `${wallpaper.id}-${frameFor(wallpaper.solar, sun)}`;
  const [session, setSession] = useState(currentSession);
  const [expired, setExpired] = useState(() => Boolean(read('openwrt-panel.expired')));
  const { toast } = useFeedback();
  // Signing in plays out over the panel as it mounts (login/arrival.js), and signing out over the
  // sign-in page (login/departure.js); going the other way stops either.
  const arrival = useRef(null);
  const departure = useRef(null);
  useEffect(() => {
    if (session) departure.current?.cancel();
    else arrival.current?.cancel();
  }, [session]);

  useEffect(() => {
    scene.setTune(DEFAULT_TUNE);
  }, [scene]);
  useEffect(() => {
    if (background) scene.setBackground(background);
  }, [scene, background]);
  useEffect(() => {
    const lost = () => {
      setExpired(true);
      setSession(null);
    };
    window.addEventListener('panel-session-expired', lost);
    const restarted = () => { setExpired(false); setSession(null); };
    window.addEventListener('panel-device-restarted', restarted);
    return () => {
      window.removeEventListener('panel-session-expired', lost);
      window.removeEventListener('panel-device-restarted', restarted);
    };
  }, []);
  useEffect(() => {
    if (!session) return;
    // Check when this tab is active again. The development expiry case also has a fixed deadline.
    const verify = () => {
      if (!document.hidden) checkSession().catch(() => {});
    };
    verify();
    checkHistory().catch(() => {});
    document.addEventListener('visibilitychange', verify);
    const check =
      import.meta.env.DEV &&
      __PANEL_SIMULATOR__ &&
      new URLSearchParams(location.search).get('mock') === 'expire'
        ? setInterval(verify, 2000)
        : null;
    return () => {
      clearInterval(check);
      document.removeEventListener('visibilitychange', verify);
    };
  }, [session]);
  useEffect(() => {
    document.documentElement.dataset.route = session ? 'panel' : 'login';
    if (session === null) document.title = 'OpenWrt';
  }, [session]);

  const signOut = async () => {
    if (!(await mayLeave())) return;
    // The panel goes at once, its copy playing out over the sign-in page while the router is
    // told; logout() reads the session from storage, not from here.
    arrival.current?.cancel();
    departure.current?.cancel();
    departure.current = captureShell(scene);
    setExpired(false);
    setSession(null);
    try {
      await logout();
    } catch {
      toast(msg('已退出此标签页。路由器未确认注销，远端会话将在超时后失效。'), 'error');
    }
  };

  return (
    <>
      <Backdrop />
      {session ? (
        <Shell
          session={session}
          onSignOut={signOut}
          now={now}
          wallpaper={wallpaper}
          onWallpaper={setWallpaper}
        />
      ) : (
        <LoginPage
          now={now}
          phase={phaseOf(sun)}
          wallpaper={wallpaper}
          onWallpaper={setWallpaper}
          expired={expired}
          onSignedIn={s => {
            arrival.current?.cancel();
            departure.current?.cancel();
            arrival.current = captureLogin(scene);
            setExpired(false);
            setSession(s);
          }}
        />
      )}
    </>
  );
}
