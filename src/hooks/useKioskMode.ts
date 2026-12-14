import { useCallback, useEffect, useRef, useState } from 'react';
import { attractValues, publishKioskBreadcrumbs } from '../engine/kioskMode';
import type { ChromashiftRefs, ChromashiftStore } from './useChromashiftStore';

const ATTRACT_TICK_MS = 2000;

export function useKioskMode(refs: ChromashiftRefs, store: ChromashiftStore): {
  isFullscreen: boolean;
  toggleFullscreen: () => Promise<void>;
} {
  const { state, actions } = store;
  const { containerRef } = refs;
  const {
    kioskEnabled,
    kioskUiHidden,
    kioskAttractMode,
    shortcutsOverlayVisible,
  } = state.ui;

  const [isFullscreen, setIsFullscreen] = useState(false);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const attractStartRef = useRef(0);

  useEffect(() => {
    attractStartRef.current = performance.now();
  }, []);

  useEffect(() => {
    publishKioskBreadcrumbs(kioskEnabled);
  }, [kioskEnabled]);

  const releaseWakeLock = useCallback(() => {
    void wakeLockRef.current?.release();
    wakeLockRef.current = null;
  }, []);

  const requestWakeLock = useCallback(async () => {
    if (!('wakeLock' in navigator)) return;
    try {
      wakeLockRef.current = await navigator.wakeLock.request('screen');
    } catch {
      wakeLockRef.current = null;
    }
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      // Fullscreen may be blocked without a user gesture.
    }
  }, [containerRef]);

  useEffect(() => {
    const onFullscreenChange = () => {
      const active = document.fullscreenElement === containerRef.current;
      setIsFullscreen(active);
      if (active) {
        void requestWakeLock();
      } else {
        releaseWakeLock();
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    onFullscreenChange();
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, [containerRef, requestWakeLock, releaseWakeLock]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && document.fullscreenElement === containerRef.current) {
        void requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [containerRef, requestWakeLock]);

  useEffect(() => () => releaseWakeLock(), [releaseWakeLock]);

  // Kiosk keeps the show running — no paused frames while chrome is hidden.
  useEffect(() => {
    if (kioskEnabled && kioskUiHidden && state.engine.paused) {
      actions.setIsPaused(false);
    }
  }, [kioskEnabled, kioskUiHidden, state.engine.paused, actions]);

  // Attract plays the session's timeline, looped, when it has one — an
  // authored performance instead of a drift. It stops when attract ends.
  const hasTimeline = state.timeline.document !== null;
  const attracting = kioskEnabled && kioskUiHidden && kioskAttractMode;
  useEffect(() => {
    if (!attracting || !hasTimeline) return;
    actions.dispatch({ type: 'timeline/transport', transport: 'playing', positionMs: 0, forceLoop: true });
    return () => actions.dispatch({ type: 'timeline/transport', transport: 'stopped' });
  }, [attracting, hasTimeline, actions]);

  // Without a timeline: the built-in slow drift (`engine/kioskMode.ts`).
  useEffect(() => {
    if (!attracting || hasTimeline) return;

    const id = window.setInterval(() => {
      const t = (performance.now() - attractStartRef.current) / 1000;
      for (const { path, value } of attractValues(t)) actions.setParam(path, value);
    }, ATTRACT_TICK_MS);

    return () => window.clearInterval(id);
  }, [attracting, hasTimeline, actions]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName;
      if (target?.isContentEditable || tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
        return;
      }

      if (event.key === 'Escape') {
        if (shortcutsOverlayVisible) {
          event.preventDefault();
          actions.setShortcutsOverlayVisible(false);
          return;
        }
        if (kioskUiHidden) {
          event.preventDefault();
          actions.setKioskUiHidden(false);
          void document.exitFullscreen().catch(() => undefined);
        }
        return;
      }

      if (event.key === '?' || (event.key === '/' && event.shiftKey)) {
        event.preventDefault();
        actions.setShortcutsOverlayVisible(!shortcutsOverlayVisible);
        return;
      }

      if (event.key === 'f' || event.key === 'F') {
        event.preventDefault();
        void toggleFullscreen();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    actions,
    kioskUiHidden,
    shortcutsOverlayVisible,
    toggleFullscreen,
  ]);

  return { isFullscreen, toggleFullscreen };
}
