"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  SEEK_STEP_SECONDS,
  clampTime,
  initialPlayerState,
  mediaErrorMessage,
  parseStoredPosition,
  playerReducer,
  positionKey,
  resumeFrom,
  shouldSavePosition,
  toPositionState,
  type PlaybackRate,
  type PlayerState,
  type Track,
} from "@/lib/player";

export type QueueHandlers = {
  onPrevious?: () => void;
  onNext?: () => void;
  /** Al terminar la pista (p. ej. encadenar la siguiente de la cola). */
  onEnded?: () => void;
};

export type PlayerContextValue = PlayerState & {
  hasPrevious: boolean;
  hasNext: boolean;
  load: (track: Track, options?: { autoplay?: boolean }) => void;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  seekBy: (deltaSeconds: number) => void;
  seekTo: (seconds: number) => void;
  setRate: (rate: PlaybackRate) => void;
  /** Devuelve el cleanup que quita los handlers. */
  setQueueHandlers: (handlers: QueueHandlers) => () => void;
  previous: () => void;
  next: () => void;
  close: () => void;
  fullPlayerMounted: boolean;
};

const PlayerContext = createContext<PlayerContextValue | null>(null);
const FullPlayerRegistryContext = createContext<(() => () => void) | null>(null);

function readPosition(id: string): number | null {
  try {
    return parseStoredPosition(localStorage.getItem(positionKey(id)));
  } catch {
    return null;
  }
}

function clearPosition(id: string) {
  try {
    localStorage.removeItem(positionKey(id));
  } catch {
    // Safari privado puede lanzar.
  }
}

function setSessionHandler(
  action: MediaSessionAction,
  handler: MediaSessionActionHandler | null,
) {
  if (!("mediaSession" in navigator)) return;
  try {
    navigator.mediaSession.setActionHandler(action, handler);
  } catch {
    // Acción no soportada en este navegador.
  }
}

function setPlaybackState(state: MediaSessionPlaybackState) {
  if (!("mediaSession" in navigator)) return;
  try {
    navigator.mediaSession.playbackState = state;
  } catch {
    // ignorar
  }
}

function updateMetadata(track: Track) {
  if (!("mediaSession" in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.subtitle,
      album: "Rumbo",
      artwork: track.artworkUrl
        ? [{ src: track.artworkUrl }]
        : [{ src: "/apple-icon", sizes: "180x180", type: "image/png" }],
    });
  } catch {
    // ignorar
  }
}

function updatePositionState(audio: HTMLAudioElement) {
  if (!("mediaSession" in navigator)) return;
  const s = toPositionState({
    duration: audio.duration,
    currentTime: audio.currentTime,
    rate: audio.playbackRate,
  });
  if (!s) return;
  try {
    navigator.mediaSession.setPositionState(s);
  } catch {
    // ignorar
  }
}

/**
 * Única fuente de `<audio>` de la app (RB-10 cachea solo estas URLs).
 * Montado en `src/app/(app)/layout.tsx`.
 */
export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(playerReducer, initialPlayerState);
  const [queue, setQueue] = useState({ hasPrevious: false, hasNext: false });
  const [fullPlayers, setFullPlayers] = useState(0);

  const audioRef = useRef<HTMLAudioElement>(null);
  const trackRef = useRef<Track | null>(null);
  const lastSavedRef = useRef(0);
  const queueRef = useRef<QueueHandlers>({});
  const pendingResumeRef = useRef(false);
  const failedRef = useRef(false);

  const writePosition = useCallback((id: string, t: number) => {
    try {
      localStorage.setItem(positionKey(id), t.toFixed(1));
    } catch {
      // Safari privado puede lanzar.
    }
    lastSavedRef.current = t;
  }, []);

  const saveCurrentPosition = useCallback(() => {
    const audio = audioRef.current;
    const track = trackRef.current;
    if (audio && track && audio.currentTime > 0) {
      writePosition(track.id, audio.currentTime);
    }
  }, [writePosition]);

  const play = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.play().catch((err: unknown) => {
      const name = err instanceof Error ? err.name : "";
      if (name === "AbortError") return;
      if (name === "NotAllowedError") {
        dispatch({ type: "pause" });
        return;
      }
      failedRef.current = true;
      dispatch({ type: "error", message: "No se pudo reproducir el audio." });
    });
  }, []);

  const pause = useCallback(() => {
    audioRef.current?.pause();
  }, []);

  const toggle = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) play();
    else pause();
  }, [play, pause]);

  const seekTo = useCallback((s: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const d = Number.isFinite(audio.duration) ? audio.duration : 0;
    audio.currentTime = clampTime(s, d);
    dispatch({ type: "timeupdate", currentTime: audio.currentTime });
  }, []);

  const seekBy = useCallback(
    (delta: number) => {
      const audio = audioRef.current;
      if (!audio) return;
      seekTo(audio.currentTime + delta);
    },
    [seekTo],
  );

  const setRate = useCallback((r: PlaybackRate) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = r;
    audio.defaultPlaybackRate = r;
  }, []);

  const load = useCallback(
    (track: Track, { autoplay = false }: { autoplay?: boolean } = {}) => {
      const audio = audioRef.current;
      if (!audio) return;
      // Misma pista en error: reasignar src reinicia la carga (reintento).
      const failed = failedRef.current || audio.error !== null;
      if (trackRef.current?.id === track.id && !failed) {
        if (autoplay) play();
        return;
      }
      failedRef.current = false;
      saveCurrentPosition();
      trackRef.current = track;
      lastSavedRef.current = 0;
      pendingResumeRef.current = true;
      const rate = audio.defaultPlaybackRate;
      audio.src = track.url;
      audio.defaultPlaybackRate = rate;
      audio.playbackRate = rate;
      dispatch({ type: "load", track, autoplay });
      updateMetadata(track);
      if (autoplay) play();
    },
    [play, saveCurrentPosition],
  );

  const setQueueHandlers = useCallback((h: QueueHandlers) => {
    queueRef.current = h;
    setQueue({ hasPrevious: !!h.onPrevious, hasNext: !!h.onNext });
    setSessionHandler(
      "previoustrack",
      h.onPrevious ? () => queueRef.current.onPrevious?.() : null,
    );
    setSessionHandler(
      "nexttrack",
      h.onNext ? () => queueRef.current.onNext?.() : null,
    );
    return () => {
      if (queueRef.current === h) {
        queueRef.current = {};
        setQueue({ hasPrevious: false, hasNext: false });
        setSessionHandler("previoustrack", null);
        setSessionHandler("nexttrack", null);
      }
    };
  }, []);

  const previous = useCallback(() => queueRef.current.onPrevious?.(), []);
  const next = useCallback(() => queueRef.current.onNext?.(), []);

  const close = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    saveCurrentPosition();
    audio.pause();
    trackRef.current = null;
    failedRef.current = false;
    audio.removeAttribute("src");
    audio.load();
    dispatch({ type: "reset" });
    if ("mediaSession" in navigator) {
      try {
        navigator.mediaSession.metadata = null;
        navigator.mediaSession.playbackState = "none";
        navigator.mediaSession.setPositionState();
      } catch {
        // ignorar
      }
    }
  }, [saveCurrentPosition]);

  const registerFullPlayer = useCallback(() => {
    setFullPlayers((c) => c + 1);
    return () => setFullPlayers((c) => c - 1);
  }, []);

  // Eventos del <audio>.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onLoadedMetadata = () => {
      dispatch({ type: "durationchange", duration: audio.duration });
      const track = trackRef.current;
      if (pendingResumeRef.current && track) {
        const t = resumeFrom(readPosition(track.id), audio.duration);
        if (t > 0) audio.currentTime = t;
      }
      pendingResumeRef.current = false;
      updatePositionState(audio);
    };
    const onDurationChange = () =>
      dispatch({ type: "durationchange", duration: audio.duration });
    const onTimeUpdate = () => {
      dispatch({ type: "timeupdate", currentTime: audio.currentTime });
      const track = trackRef.current;
      if (track && shouldSavePosition(lastSavedRef.current, audio.currentTime)) {
        writePosition(track.id, audio.currentTime);
      }
    };
    const onPlaying = () => {
      dispatch({ type: "playing" });
      setPlaybackState("playing");
      updatePositionState(audio);
    };
    const onPause = () => {
      dispatch({ type: "pause" });
      if (trackRef.current) {
        setPlaybackState("paused");
        saveCurrentPosition();
        updatePositionState(audio);
      }
    };
    const onWaiting = () => dispatch({ type: "waiting" });
    const onSeeked = () => updatePositionState(audio);
    const onRateChange = () => {
      dispatch({ type: "ratechange", rate: audio.playbackRate });
      updatePositionState(audio);
    };
    const onEnded = () => {
      dispatch({ type: "ended" });
      const track = trackRef.current;
      if (track) clearPosition(track.id);
      setPlaybackState("paused");
      updatePositionState(audio);
      queueRef.current.onEnded?.();
    };
    const onError = () => {
      if (!trackRef.current) return;
      failedRef.current = true;
      dispatch({ type: "error", message: mediaErrorMessage(audio.error?.code) });
    };
    const onPageHide = () => saveCurrentPosition();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") saveCurrentPosition();
    };

    const listeners: [string, EventListener][] = [
      ["loadedmetadata", onLoadedMetadata],
      ["durationchange", onDurationChange],
      ["timeupdate", onTimeUpdate],
      ["playing", onPlaying],
      ["pause", onPause],
      ["waiting", onWaiting],
      ["seeked", onSeeked],
      ["ratechange", onRateChange],
      ["ended", onEnded],
      ["error", onError],
    ];
    for (const [name, fn] of listeners) audio.addEventListener(name, fn);
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      for (const [name, fn] of listeners) audio.removeEventListener(name, fn);
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [saveCurrentPosition, writePosition]);

  // Handlers fijos de Media Session.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    setSessionHandler("play", () => play());
    setSessionHandler("pause", () => pause());
    setSessionHandler("seekbackward", (d) =>
      seekBy(-(d.seekOffset ?? SEEK_STEP_SECONDS)),
    );
    setSessionHandler("seekforward", (d) =>
      seekBy(d.seekOffset ?? SEEK_STEP_SECONDS),
    );
    setSessionHandler("seekto", (d) => {
      if (typeof d.seekTime !== "number") return;
      if (d.fastSeek && "fastSeek" in audio) audio.fastSeek(d.seekTime);
      else audio.currentTime = d.seekTime;
      updatePositionState(audio);
    });
    return () => {
      for (const a of [
        "play",
        "pause",
        "seekbackward",
        "seekforward",
        "seekto",
      ] as const) {
        setSessionHandler(a, null);
      }
    };
  }, [play, pause, seekBy]);

  const fullPlayerMounted = fullPlayers > 0;
  const value = useMemo<PlayerContextValue>(
    () => ({
      ...state,
      hasPrevious: queue.hasPrevious,
      hasNext: queue.hasNext,
      load,
      play,
      pause,
      toggle,
      seekBy,
      seekTo,
      setRate,
      setQueueHandlers,
      previous,
      next,
      close,
      fullPlayerMounted,
    }),
    [
      state,
      queue,
      load,
      play,
      pause,
      toggle,
      seekBy,
      seekTo,
      setRate,
      setQueueHandlers,
      previous,
      next,
      close,
      fullPlayerMounted,
    ],
  );

  return (
    <PlayerContext value={value}>
      <FullPlayerRegistryContext value={registerFullPlayer}>
        {children}
      </FullPlayerRegistryContext>
      <audio ref={audioRef} preload="metadata" />
    </PlayerContext>
  );
}

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error("usePlayer debe usarse dentro de <PlayerProvider>.");
  return ctx;
}

/** Marca que hay un reproductor completo montado (oculta el mini-player). */
export function useRegisterFullPlayer(): void {
  const register = useContext(FullPlayerRegistryContext);
  useEffect(() => register?.(), [register]);
}
