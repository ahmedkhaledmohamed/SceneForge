import { useEffect, useState } from "react";
import { Brand } from "../components/Icon";
import harbour from "../../../site/images/harbour.svg";

const shots = [
  { name: "The lighthouse", start: 0, duration: 3, move: "Push in",
    direction: "Move slowly toward the lantern as the sun reaches the horizon." },
  { name: "The crossing", start: 3, duration: 5, move: "Pan left",
    direction: "Follow the line of the water to reveal a lone sailboat." },
];
const duration = shots[1].start + shots[1].duration;

export default function HarbourDemo() {
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const shot = time < shots[1].start ? shots[0] : shots[1];
  const progress = (time - shot.start) / shot.duration;

  useEffect(() => {
    if (!playing) return;
    const start = performance.now() - time * 1000;
    let frame: number;
    function tick(now: number) {
      const next = Math.max(0, (now - start) / 1000);
      setTime(Math.min(next, duration));
      if (next >= duration) setPlaying(false);
      else frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  function seek(seconds: number) {
    setPlaying(false);
    setTime(seconds);
  }

  return (
    <main className="shell sample">
      <header className="row">
        <a href="/landing/" aria-label="Back to Amesroom Studio"><Brand /></a>
        <span className="pill">Read-only demo</span>
        <a className="btn" href="/app">Open studio →</a>
      </header>
      <h1>Harbour at dusk</h1>
      <p>Two shots · 8 seconds · 16:9</p>
      <div className="sample-layout">
        <section aria-label="Sequence preview">
          <div className="sample-frame">
            <img src={harbour} alt={shot.name} style={{
              transform: shot === shots[0]
                ? `translateX(-33.3333%) scale(${1 + progress * 0.18})`
                : `translateX(${-28 * (1 - progress)}%)`,
            }} />
          </div>
          <div className="row sample-controls">
            <button onClick={() => {
              if (time >= duration) setTime(0);
              setPlaying(!playing);
            }}>{playing ? "Pause" : time >= duration ? "Replay" : "Play"}</button>
            <input type="range" aria-label="Preview position" min="0" max={duration}
              step="0.01" value={time} onChange={e => seek(e.target.valueAsNumber)} />
            <span className="mono">{time.toFixed(1)}s</span>
          </div>
          <p>This preview moves a camera across an illustration. Playback runs in your browser without a provider or credits.</p>
        </section>
        <section aria-label="Shot direction">
          <h2>Sequence</h2>
          {shots.map((item, index) => (
            <button key={item.name} className="ghost" aria-pressed={shot === item}
              onClick={() => seek(item.start)}>
              <span>0:0{item.start}</span>
              <strong>{item.name}</strong>
              <span>{item.duration}s</span>
              <small>Shot {index + 1} · {item.move}</small>
            </button>
          ))}
          <h2>Shared direction</h2>
          <p><b>Profile</b> Coastal stories in simple geometric shapes.</p>
          <p><b>Project</b> Keep the same amber sky and indigo water across both shots.</p>
          <p><b>Shot</b> {shot.direction}</p>
        </section>
      </div>
    </main>
  );
}
