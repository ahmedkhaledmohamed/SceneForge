import type { ModelInfo } from "../types";

const cues = [
  ["Hold position", "Keep the subject in place throughout the shot."],
  ["Stay on path", "Follow the visible path and stay within its edges."],
  ["Keep details", "Preserve the subject’s appearance and proportions from frame to frame."],
];

export function MotionCues({ text, edit, disabled }: {
  text: string; edit: (text: string) => void; disabled?: boolean;
}) {
  return <details className="motion-cues">
    <summary>Refine motion</summary>
    <p>Describe one action and where it ends. Add a cue to your prompt, then edit it to fit the shot.</p>
    <div>{cues.map(([label, cue]) =>
      <button key={label} type="button" disabled={disabled || text.includes(cue)}
        onClick={() => edit([text.trimEnd(), cue].filter(Boolean).join("\n"))}>{label}</button>)}</div>
  </details>;
}

export function ClipModes({ model, seconds, change, quote, disabled }: {
  model: ModelInfo; seconds: number; change: (seconds: number) => void;
  quote: (seconds: number) => string; disabled?: boolean;
}) {
  const final = model.default_seconds ?? 5;
  const draft = Math.max(...Object.keys(model.estimates).map(Number).filter(s => s < final && s <= 3));
  if (!Number.isFinite(draft) || model.estimates[final] == null) return null;
  return <div className="clip-modes" role="group" aria-label="Clip presets">
    {([[draft, "Draft"], [final, "Final"]] as const).map(([length, name]) =>
      <button type="button" key={name} disabled={disabled} aria-pressed={seconds === length}
        onClick={() => change(length)}>
        <strong>{name}</strong><span>{length}s · {quote(length)}</span>
      </button>)}
    <small>Draft tests a shorter action at the same resolution. Final is a separate paid generation. Motion may vary.</small>
  </div>;
}
