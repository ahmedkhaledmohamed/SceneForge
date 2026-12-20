import { useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { media } from "../api";
import { useProject } from "../hooks";

function timestamp(seconds: number) {
  return Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
}

export default function ProjectGuide() {
  const { prof = "", slug = "" } = useParams();
  const { data: project, isLoading, error } = useProject(prof, slug);
  const reel = useRef<HTMLVideoElement>(null);
  const tour = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  if (isLoading) return <p role="status">Loading project guide…</p>;
  if (error || !project?.guide) return (
    <main className="project-guide">
      <h1>Guide unavailable</h1>
      <p>Check that you opened the shared link with the invited account.</p>
      <Link to="/app">Your projects</Link>
    </main>
  );

  const file = (name: string) => media(prof, slug, "guide/" + name);
  function jumpTo(seconds: number) {
    const video = tour.current;
    if (!video) return;
    video.currentTime = seconds;
    video.focus({ preventScroll: true });
    video.scrollIntoView({ block: "nearest" });
    void video.play().catch(() => video.focus());
  }

  return (
    <main className="project-guide">
      <header>
        <div>
          <span>Project guide</span>
          <h1>{project.name}</h1>
        </div>
        <Link className="open-project" to={`/${prof}/p/${slug}`}>Open project <span aria-hidden="true">↗</span></Link>
        <a className="skip-reel" href="#walkthrough">Walkthrough ↓</a>
      </header>
      <div className="guide-players">
        <section>
          <h2>Finished reel</h2>
          <video ref={reel} aria-label="Finished reel" controls playsInline preload="metadata"
            src={file("reel.mp4")} poster={file("reel.webp")}
            onPlay={() => tour.current?.pause()} onError={() => setFailed(true)} />
        </section>
        <section>
          <h2 id="walkthrough">How it was made</h2>
          <video ref={tour} aria-label="Walkthrough with English captions" controls playsInline preload="metadata"
            src={file("walkthrough.mp4")} poster={file("walkthrough.webp")}
            onPlay={() => reel.current?.pause()} onError={() => setFailed(true)} />
          {project.guide.chapters.length > 0 && <div className="guide-chapters" role="group" aria-label="Walkthrough chapters">
            {project.guide.chapters.map(({ start, title }) =>
              <button key={start} className="ghost" onClick={() => jumpTo(start)}>
                <span>{timestamp(start)}</span>{title}
              </button>
            )}
          </div>}
        </section>
      </div>
      {failed && <p role="alert">A video couldn’t load. <button className="ghost" onClick={() => window.location.reload()}>Try again</button></p>}
      <p className="muted">Watching and exploring this project is free. Prices in the walkthrough are examples. You’ll see the current price before you generate anything new.</p>
    </main>
  );
}
