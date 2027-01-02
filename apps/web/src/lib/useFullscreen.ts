import { useCallback, useEffect, useState } from 'react';

type FullscreenDoc = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type FullscreenEl = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

type LockableOrientation = ScreenOrientation & {
  lock?: (orientation: 'landscape' | 'landscape-primary' | 'portrait' | 'any') => Promise<void>;
  unlock?: () => void;
};

function getNativeFullscreenEl(): Element | null {
  if (typeof document === 'undefined') return null;
  const doc = document as FullscreenDoc;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

function getIsLandscape(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(orientation: landscape)').matches;
}

function isCoarseTouchDevice(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(pointer: coarse)').matches;
}

export interface ToggleFullscreenOptions {
  /** Attempt to lock screen orientation to landscape on mobile/touch devices (Android Chrome/PWA). */
  preferLandscape?: boolean;
}

/**
 * Cross-platform Fullscreen & Horizontal-Phone Theater hook for Mahjong & VR Poker.
 * - Uses native Fullscreen API (`navigationUI: 'hide'`) on Desktop & Android Chrome.
 * - On touch devices, optionally locks orientation to landscape for full-width gameplay.
 * - Seamlessly falls back to immersive theater fullscreen (`html.is-immersive-fullscreen`)
 *   on iOS Safari, where native requestFullscreen is restricted on non-video elements.
 */
export function useFullscreen() {
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return (
      Boolean(getNativeFullscreenEl()) ||
      document.documentElement.classList.contains('is-immersive-fullscreen')
    );
  });

  const [isLandscape, setIsLandscape] = useState<boolean>(() => getIsLandscape());

  useEffect(() => {
    const syncFullscreen = () => {
      const nativeEl = getNativeFullscreenEl();
      const active =
        Boolean(nativeEl) ||
        document.documentElement.classList.contains('is-immersive-fullscreen');
      setIsFullscreen(active);
      if (!active) {
        document.documentElement.classList.remove('is-landscape-fullscreen');
        try {
          (screen.orientation as LockableOrientation | undefined)?.unlock?.();
        } catch {
          // ignore orientation unlock failure
        }
      }
    };

    const syncOrientation = () => {
      setIsLandscape(getIsLandscape());
    };

    const mq = window.matchMedia?.('(orientation: landscape)');
    document.addEventListener('fullscreenchange', syncFullscreen);
    document.addEventListener('webkitfullscreenchange', syncFullscreen);
    window.addEventListener('orientationchange', syncOrientation);
    window.addEventListener('resize', syncOrientation);
    mq?.addEventListener?.('change', syncOrientation);

    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      document.removeEventListener('webkitfullscreenchange', syncFullscreen);
      window.removeEventListener('orientationchange', syncOrientation);
      window.removeEventListener('resize', syncOrientation);
      mq?.removeEventListener?.('change', syncOrientation);
    };
  }, []);

  // Clean up immersive classes & orientation lock on unmount so leaving a table restores normal chrome
  useEffect(() => {
    return () => {
      document.documentElement.classList.remove('is-immersive-fullscreen');
      document.documentElement.classList.remove('is-landscape-fullscreen');
      try {
        (screen.orientation as LockableOrientation | undefined)?.unlock?.();
      } catch {
        // ignore
      }
    };
  }, []);

  const toggleFullscreen = useCallback(async (options?: ToggleFullscreenOptions) => {
    if (typeof document === 'undefined') return;
    const doc = document as FullscreenDoc;
    const root = document.documentElement as FullscreenEl;
    const nativeEl = getNativeFullscreenEl();
    const isImmersive = root.classList.contains('is-immersive-fullscreen');

    if (nativeEl || isImmersive) {
      root.classList.remove('is-immersive-fullscreen');
      root.classList.remove('is-landscape-fullscreen');
      try {
        (screen.orientation as LockableOrientation | undefined)?.unlock?.();
      } catch {
        // ignore
      }
      if (nativeEl) {
        try {
          if (doc.exitFullscreen) await doc.exitFullscreen();
          else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
        } catch {
          // ignore exit failure
        }
      }
      setIsFullscreen(false);
      return;
    }

    const wantLandscape = options?.preferLandscape ?? isCoarseTouchDevice();

    // Try native fullscreen on documentElement, then document.body (some Android browsers require body)
    const bodyEl = document.body as FullscreenEl;
    let enteredNative = false;
    const tryEnter = async (el: FullscreenEl) => {
      if (el.requestFullscreen) {
        await el.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
        return true;
      }
      if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
        return true;
      }
      return false;
    };
    try {
      enteredNative = await tryEnter(root);
    } catch {
      enteredNative = false;
    }
    if (!enteredNative) {
      try {
        enteredNative = await tryEnter(bodyEl);
      } catch {
        enteredNative = false;
      }
    }

    if (!enteredNative) {
      root.classList.add('is-immersive-fullscreen');
      // Nudge mobile Safari/Chrome address bar out of view
      window.scrollTo(0, 1);
      window.setTimeout(() => window.scrollTo(0, 1), 80);
    }

    if (wantLandscape) {
      root.classList.add('is-landscape-fullscreen');
      try {
        await (screen.orientation as LockableOrientation | undefined)?.lock?.('landscape');
      } catch {
        // iOS Safari & desktop browsers ignore orientation.lock — CSS landscape layout handles rotation cleanly
      }
    }

    setIsFullscreen(true);
  }, []);

  return { isFullscreen, isLandscape, toggleFullscreen };
}
