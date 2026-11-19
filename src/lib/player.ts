export type PlayerStatus = "idle" | "loading" | "playing" | "paused" | "error";

export type Track = {
  /** `${guideId}:${variant}`; ver makeTrackId */
  id: string;
  title: string;
  subtitle: string;
  url: string;
  durationSeconds?: number;
  transcript: string;
  artworkUrl?: string;
};

export type AudioVariant = "long" | "short";

export function makeTrackId(guideId: string, variant: AudioVariant): string {
  return `${guideId}:${variant}`;
}

export const PLAYBACK_RATES = [1, 1.25, 1.5] as const;
export type PlaybackRate = (typeof PLAYBACK_RATES)[number];
export const SEEK_STEP_SECONDS = 15;
export const POSITION_SAVE_INTERVAL_SECONDS = 5;
export const RESUME_END_MARGIN_SECONDS = 5;
export const POSITION_KEY_PREFIX = "rumbo:player:position:";

export type PlayerState = {
  track: Track | null;
  status: PlayerStatus;
  currentTime: number;
  /** 0 si se desconoce */
  duration: number;
  rate: PlaybackRate;
  error: string | null;
};

export const initialPlayerState: PlayerState = {
  track: null,
  status: "idle",
  currentTime: 0,
  duration: 0,
  rate: 1,
  error: null,
};

export type PlayerAction =
  | { type: "load"; track: Track; autoplay: boolean }
  | { type: "durationchange"; duration: number }
  | { type: "timeupdate"; currentTime: number }
  | { type: "playing" }
  | { type: "pause" }
  | { type: "waiting" }
  | { type: "ended" }
  | { type: "error"; message: string }
  | { type: "ratechange"; rate: number }
  | { type: "reset" };

export function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  return Math.min(Math.max(value, min), max);
}

export function clampTime(seconds: number, duration: number): number {
  const max = Number.isFinite(duration) && duration > 0 ? duration : Infinity;
  return clamp(seconds, 0, max);
}

export function validDuration(d: number | undefined): number {
  return d !== undefined && Number.isFinite(d) && d > 0 ? d : 0;
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${ss}`;
  return `${m}:${ss}`;
}

export function toPlaybackRate(rate: number): PlaybackRate {
  let best: PlaybackRate = PLAYBACK_RATES[0];
  let bestDiff = Infinity;
  for (const r of PLAYBACK_RATES) {
    const diff = Math.abs(r - rate);
    if (diff < bestDiff) {
      best = r;
      bestDiff = diff;
    }
  }
  return best;
}

export function nextPlaybackRate(rate: PlaybackRate): PlaybackRate {
  const i = PLAYBACK_RATES.indexOf(rate);
  return PLAYBACK_RATES[(i + 1) % PLAYBACK_RATES.length];
}

export function formatPlaybackRate(rate: number): string {
  return `${new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 }).format(rate)}×`;
}

export function positionKey(trackId: string): string {
  return POSITION_KEY_PREFIX + trackId;
}

export function parseStoredPosition(raw: string | null): number | null {
  if (raw === null || raw.trim() === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

export function resumeFrom(saved: number | null, duration: number): number {
  if (saved === null) return 0;
  if (
    Number.isFinite(duration) &&
    duration > 0 &&
    saved >= duration - RESUME_END_MARGIN_SECONDS
  ) {
    return 0;
  }
  return clampTime(saved, duration);
}

export function shouldSavePosition(lastSaved: number, current: number): boolean {
  return Math.abs(current - lastSaved) >= POSITION_SAVE_INTERVAL_SECONDS;
}

export function toPositionState(input: {
  duration: number;
  currentTime: number;
  rate: number;
}): { duration: number; position: number; playbackRate: number } | null {
  const { duration, currentTime, rate } = input;
  if (!Number.isFinite(duration) || duration <= 0) return null;
  if (!Number.isFinite(rate) || rate <= 0) return null;
  return {
    duration,
    position: clamp(currentTime, 0, duration),
    playbackRate: rate,
  };
}

export function mediaErrorMessage(code: number | undefined): string {
  switch (code) {
    case 1:
      return "Se interrumpió la carga del audio.";
    case 2:
      return "Error de red al cargar el audio.";
    case 3:
      return "No se pudo decodificar el audio.";
    case 4:
      return "Formato no soportado o URL de audio inválida.";
    default:
      return "No se pudo reproducir el audio.";
  }
}

export function playerReducer(
  state: PlayerState,
  action: PlayerAction,
): PlayerState {
  switch (action.type) {
    case "load":
      return {
        track: action.track,
        status: action.autoplay ? "loading" : "paused",
        currentTime: 0,
        duration: validDuration(action.track.durationSeconds),
        error: null,
        rate: state.rate,
      };
    case "reset":
      return { ...initialPlayerState, rate: state.rate };
    case "ratechange":
      return { ...state, rate: toPlaybackRate(action.rate) };
  }
  if (state.track === null) return state;
  switch (action.type) {
    case "durationchange":
      if (!Number.isFinite(action.duration) || action.duration <= 0) {
        return state;
      }
      return { ...state, duration: action.duration };
    case "timeupdate":
      return {
        ...state,
        currentTime: clampTime(action.currentTime, state.duration),
      };
    case "playing":
      return { ...state, status: "playing", error: null };
    case "pause":
      return state.status === "error" ? state : { ...state, status: "paused" };
    case "waiting":
      return { ...state, status: "loading" };
    case "ended":
      return { ...state, status: "paused", currentTime: state.duration };
    case "error":
      return { ...state, status: "error", error: action.message };
  }
}
