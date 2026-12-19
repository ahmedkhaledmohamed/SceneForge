import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ProjectClip } from "../types";
import { media } from "../api";

export type SequenceItem = { id: string; volume: number; trim: [number, number] | null };

export function Timeline({ items, clips, profile, slug, speed, fade, locked, save, index, select, onDraft }: {
  items: SequenceItem[]; clips: Record<string, ProjectClip>; profile: string; slug: string;
  speed: number; fade: number; locked: boolean; save: (items: SequenceItem[]) => void;
  onDraft: (dirty: boolean) => void; index: number; select: (i: number) => void;
}) {
  const player = useRef<HTMLVideoElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [playing, play] = useState(false);
  const [error, report] = useState("");
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const item = items[index];
  const clip = clips[item.id];
  const duration = clip.duration_s!;
  const [start, end] = item.trim ?? [0, duration];
  const [range, setRange] = useState<[number, number]>([start, end]);
  const [from, to] = range;
  const dirty = from !== start || to !== end;
  useLayoutEffect(() => {
    onDraft(dirty);
    return () => onDraft(false);
  }, [dirty, onDraft]);
  const [time, setTime] = useState(start);
  const initialTime = useRef(start);
  const length = (entry: SequenceItem) =>
    ((entry.trim ? entry.trim[1] - entry.trim[0] : clips[entry.id].duration_s!) / speed);
  const before = items.slice(0, index).reduce((sum, entry) => sum + length(entry), 0);
  const total = items.reduce((sum, entry) => sum + length(entry), 0);
  const source = (c: ProjectClip) => media(profile, slug, c.file);
  const seek = (value: number) => {
    initialTime.current = value;
    if (player.current) player.current.currentTime = value;
    setTime(value);
  };
  function open(i: number, resume = false) {
    const next = items[i];
    const bounds: [number, number] = next.trim ?? [0, clips[next.id].duration_s!];
    setRange(bounds);
    initialTime.current = bounds[0];
    setTime(bounds[0]);
    report("");
    select(i);
    play(resume);
    if (i === index) seek(bounds[0]);
  }
  useEffect(() => {
    const video = player.current!;
    const rail = strip.current;
    const cell = rail?.children[index] as HTMLElement | undefined;
    if (rail && cell && (cell.offsetLeft < rail.scrollLeft || cell.offsetLeft + cell.offsetWidth > rail.scrollLeft + rail.clientWidth)) rail.scrollLeft = cell.offsetLeft;
    video.playbackRate = speed;
    video.volume = item.volume / 100;
    if (!playing) return;
    let active = true;
    let frame: number;
    const advance = () => {
      if (!active) return;
      active = false;
      if (!dirty && index + 1 < items.length) open(index + 1, true);
      else { play(false); seek(to); }
    };
    const tick = () => {
      if (video.currentTime >= to) advance();
      else frame = requestAnimationFrame(tick);
    };
    video.onended = advance;
    video.play().then(() => {
      if (active) frame = requestAnimationFrame(tick);
    }).catch(() => {
      if (active) { play(false); report("Preview paused. Try playing this clip again."); }
    });
    return () => {
      active = false;
      video.onended = null;
      cancelAnimationFrame(frame);
      video.pause();
    };
  }, [index, playing, speed, item.volume, to, dirty]);

  function update(next: SequenceItem) {
    play(false);
    save(items.map((entry, i) => i === index ? next : entry));
  }
  function move(a: number, b: number) {
    if (a === b || locked || dirty) return;
    const next = items.slice();
    next.splice(b, 0, ...next.splice(a, 1));
    open(b);
    save(next);
  }
  const disabled = locked || dirty;
  return <section className="cutline" aria-label="Visual timeline">
    <video key={index} ref={player} src={source(clip)} playsInline preload="auto"
      aria-label="Quick preview" onLoadedMetadata={e => { e.currentTarget.currentTime = initialTime.current; }}
      onTimeUpdate={e => setTime(e.currentTarget.currentTime)}
      onError={() => { play(false); report("This clip cannot play in this browser."); }} />
    {error && <p role="alert">{error}</p>}
    <div className="row">
      <button onClick={() => {
        if (dirty && !playing) { seek(from); play(true); return; }
        if (!playing && time >= end) { open(0, true); return; }
        play(!playing);
      }}>{playing ? "Pause" : dirty ? "Play trim" : "Play cuts"}</button>
      <span className="mono">{dirty
        ? `${((to - from) / speed).toFixed(2)}s selected`
        : `${(before + (time - start) / speed).toFixed(2)} / ${total.toFixed(2)}s`}</span>
      <span className="muted">{fade ? "Render to preview crossfades." : "Straight cuts"}</span>
    </div>
    <input aria-label="Seek sequence" type="range" min={0} max={total} step="any" disabled={dirty}
      value={before + (time - start) / speed} onChange={e => {
        let at = e.target.valueAsNumber;
        let i = 0;
        while (i < items.length - 1 && at >= length(items[i])) at -= length(items[i++]);
        const position = (items[i].trim?.[0] ?? 0) + at * speed;
        if (i !== index) open(i);
        play(false);
        seek(position);
      }} />
    <div className="cut-strip" ref={strip}>
      {items.map((entry, i) => {
        const c = clips[entry.id];
        return <button key={i} data-position={i} disabled={disabled} aria-pressed={index === i}
          aria-label={`Select clip ${i + 1} · ${entry.id}`}
          className={drag?.to === i ? "drop" : ""} style={{ flex: `${length(entry)} 0 ${length(entry) * 36}px` }}
          onClick={() => open(i)}>
          <video muted playsInline preload="metadata" src={source(c) + "#t=" + (entry.trim?.[0] ?? 0.01)} />
          <span>{i + 1} · {c.context?.shot_name || c.id}</span>
          <small>{length(entry).toFixed(1)}s</small>
          <span className="grip" title="Drag to reorder"
            onPointerDown={e => {
              if (disabled || e.button !== 0) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              setDrag({ from: i, to: i });
            }}
            onPointerMove={e => {
              if (!drag || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-position]");
              setDrag({ ...drag, to: target && strip.current?.contains(target) ? Number(target.dataset.position) : drag.from });
            }}
            onPointerCancel={() => setDrag(null)}
            onPointerUp={e => {
              if (!drag) return;
              e.stopPropagation();
              setDrag(null);
              move(drag.from, drag.to);
            }} onClick={e => e.stopPropagation()}>⠿</span>
        </button>;
      })}
    </div>
    <div className="row">
      <strong>Clip {index + 1} · {item.id}</strong>
      <button className="ghost" disabled={disabled || !index} onClick={() => move(index, index - 1)}>Move left</button>
      <button className="ghost" disabled={disabled || index === items.length - 1} onClick={() => move(index, index + 1)}>Move right</button>
      <select value="" aria-label="Replace clip" disabled={disabled} onChange={e => update({ ...item, id: e.target.value })}>
        <option disabled value="">Replace clip…</option>
        {Object.values(clips).filter(c => c.file && c.id !== item.id).map(c => {
          const short = !c.duration_s || !!item.trim && c.duration_s < end;
          return <option key={c.id} value={c.id} disabled={short}>
            {c.id} {c.context?.shot_name} · {c.duration_s ?? "?"}s {short && "(cannot fit trim)"}
          </option>;
        })}
      </select>
    </div>
    <div className="cut-trim">
      <label>In · {from.toFixed(2)}s
        <input aria-label="Trim start" type="range" min={0} max={duration} step={0.01} value={from}
          disabled={locked} onChange={e => {
            const value = Math.max(0, Math.min(to - 0.1, e.target.valueAsNumber));
            play(false); setRange([value, to]); seek(value);
          }} />
      </label>
      <label>Out · {to.toFixed(2)}s
        <input aria-label="Trim end" type="range" min={0} max={duration} step={0.01} value={to}
          disabled={locked} onChange={e => {
            const value = Math.min(duration, Math.max(from + 0.1, e.target.valueAsNumber));
            play(false); setRange([from, value]); seek(value);
          }} />
      </label>
      <button disabled={locked || !dirty} onClick={() => update({ ...item, trim: from === 0 && to === duration ? null : range })}>Apply trim</button>
      {item.trim && !dirty && <button className="ghost" disabled={locked} onClick={() => update({ ...item, trim: null })}>Reset trim</button>}
      {dirty && <button className="ghost" onClick={() => open(index)}>Cancel</button>}
    </div>
  </section>;
}
