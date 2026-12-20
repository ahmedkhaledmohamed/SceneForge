import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { PublishedWork } from "../types";
import Icon from "./Icon";

type Entry = PublishedWork["entries"][number];
const link = { target: "_blank", rel: "noopener noreferrer" };
const date = (iso?: string) => iso && new Date(iso + "T00:00:00").toLocaleDateString(undefined,
  { day: "numeric", month: "short", year: "numeric" });

function Source({ entry, dismiss }: {entry: Entry; dismiss: () => void}) {
  const panel = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = panel.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog className="source-preview" ref={panel} onCancel={dismiss} aria-label={entry.title}
    onClick={e => { if (e.target === e.currentTarget) dismiss(); }}>
    <div>
      <header className="sheet-head">
        <span>{entry.channel}{entry.date && " · " + date(entry.date)}</span>
        <button aria-label="Close post" className="icon-close" onClick={dismiss}><Icon name="close" /></button>
      </header>
      <div className="source-content">
        {entry.cover && <img src={"data:image/webp;base64," + entry.cover} alt="" />}
        <section>
          <h2>{entry.title}</h2>
          {entry.summary && <p>{entry.summary}</p>}
          <a {...link} href={entry.url}>Open original ↗</a>
          {!!entry.items?.length && <>
            <h3>Related links · {entry.items.length}</h3>
            {entry.items.map((item, i) => <div className="source-item" key={i}>
              <a {...link} href={item.url}>{item.name} ↗</a>
              {item.image && <a {...link} aria-label={"View image of " + item.name} href={item.image}><Icon name="photo" /></a>}
            </div>)}
          </>}
        </section>
      </div>
    </div>
  </dialog>;
}

export default function PublishedArchive({ prof }: {prof: string}) {
  const { data, error } = useQuery({queryKey: ["sources", prof], queryFn: () => api.sources(prof), gcTime: 0});
  const [channel, setChannel] = useState("");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(24);
  const [active, open] = useState<Entry>();
  if (error) return <p role="alert">{error.message}</p>;
  if (!data) return <p role="status">Loading published work…</p>;
  const words = query.trim().toLowerCase().split(/\s+/);
  const matches = data.entries.filter(entry => {
    if (channel && entry.channel !== channel) return false;
    const content = [entry.title, entry.summary, entry.channel, entry.date, ...(entry.items ?? []).map(i => i.name)].join(" ").toLowerCase();
    return words.every(word => content.includes(word));
  });
  const linked = data.entries.reduce((sum, e) => sum + (e.items?.length ?? 0), 0);

  return <section className="published-archive" aria-label="Published work">
    <div className="archive-heading">
      <div>
        <h2>{data.entries.length} posts{linked > 0 && " · " + linked + " related links"}</h2>
        <p>Browse privately. Posts and links stay out of generation prompts.</p>
      </div>
      <div className="channel-links">{data.channels.map(c => <a {...link} key={c.name} href={c.url}>{c.name} ↗</a>)}</div>
    </div>
    {data.note && <p className="archive-note">{data.note}</p>}
    <div className="archive-filters">
      <input type="search" value={query} aria-label="Search published work" placeholder="Search posts, brands and items"
        onChange={e => { setQuery(e.target.value); setLimit(24); }} />
      <div className="filter-strip">
        {["", ...data.channels.map(c => c.name)].map(name => {
          const count = name ? data.entries.filter(e => e.channel === name).length : data.entries.length;
          return count > 0 && <button key={name} aria-pressed={name === channel}
            onClick={() => { setChannel(name); setLimit(24); }}>{name || "All"} <small>{count}</small></button>;
        })}
      </div>
    </div>
    <p role="status" className="archive-count">{matches.length === 1 ? "1 match" : matches.length + " matches"}</p>
    <div className="published-grid">
      {matches.slice(0, limit).map((entry, index) => <button className="published-post" key={index} onClick={() => open(entry)}>
        {entry.cover && <img loading="lazy" src={"data:image/webp;base64," + entry.cover} alt="" />}
        <span>{entry.channel}{entry.date && " · " + date(entry.date)}</span>
        <strong>{entry.title}</strong>
        <small>{entry.items?.length ? entry.items.length + " links" : "View post ↗"}</small>
      </button>)}
    </div>
    {matches.length > limit && <button className="ghost" onClick={() => setLimit(limit + 24)}>Show more</button>}
    {!matches.length && <button className="ghost" onClick={() => { setChannel(""); setQuery(""); }}>Clear filters</button>}
    {active && <Source entry={active} dismiss={() => open(undefined)} />}
  </section>;
}
