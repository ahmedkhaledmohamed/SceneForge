import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, media } from "../api";
import { useAuth } from "../AuthProvider";
import { Picker } from "../components/Controls";
import CostHistory from "../components/CostHistory";
import { reviewName } from "../components/ModelPills";
import { toastError } from "../components/toast";
import type { Comparison, ModelStats, ProfileAnalytics, ProjectAnalytics, ProjectCost, ProjectFees } from "../types";
import { formatUsd as usd } from "../util";

const dollars = (cents: number) => (cents / 100).toFixed(2);
const money = (value: number) => usd(Math.round(value * 1e8) / 1e8);
const display = (value: number) => Math.abs(value) < 0.01 ? money(value) : usd(Math.round(value * 100) / 100);

function selection(stats: ModelStats) {
  const image = stats.kind === "image";
  const completed = image ? stats.images : stats.clips - stats.clips_failed;
  const accepted = image ? stats.favorites : stats.clips_kept;
  return { completed, accepted, unit: image ? "favorite" : "kept clip" };
}

function ModelResults({ data }: { data: ProjectAnalytics }) {
  const stats = Object.entries(data.models).sort((a, b) => b[1].spend_usd - a[1].spend_usd);
  const peak = Math.max(0.00000001, ...stats.map(([, row]) => row.spend_usd));
  const groups = [
    { kind: "image", title: "Images", unit: "favorite" },
    { kind: "video", title: "Clips", unit: "kept clip" },
  ];
  const other = stats.filter(([, s]) => !groups.some(g => g.kind === s.kind));
  const maxWeek = Math.max(0.00000001, ...data.spend_trend.map(w => w.spend_usd));
  return <>
    <p>Favorite images and keep clips to track what you use. Costs include discarded and billed failed attempts.
      Free previews, imports and copies don’t count as paid results.</p>
    {groups.map(({ kind, title, unit }) => {
      const rows = stats.filter(([, s]) => s.kind === kind);
      const accepted = rows.reduce((sum, [, s]) => sum + selection(s).accepted, 0);
      const spend = rows.reduce((sum, [, s]) => sum + s.spend_usd, 0);
      const pending = rows.some(([, s]) => s.reserved);
      if (!rows.length) return null;
      return <section key={kind}>
        <div className="report-line"><h2>{title}</h2>
          <span>{accepted > 0 && !pending ? money(spend / accepted) + " per " + unit : money(spend) + " total"}</span>
        </div>
        {rows.map(([key, stats]) => {
          const { completed, accepted } = selection(stats);
          const each = stats.cost_per_favorite ?? stats.cost_per_kept;
          return <div className="model-balance" key={key}>
            <div><b>{reviewName(key)}</b>
              <small>{completed} completed{stats.clips_failed > 0 && " · " + stats.clips_failed + " failed"}</small>
            </div>
            <div>{accepted} {kind === "image" ? (accepted === 1 ? "favorite" : "favorites") : "kept"}
              <small>{completed ? Math.round(accepted / completed * 100) + "% selected" : "No results"}</small></div>
            <div>{money(stats.spend_usd)}
              <small>{stats.reserved ? money(stats.reserved) + " pending" : stats.estimated ? "Includes estimates" : "Confirmed"}</small>
              <div className="spend-line"><i style={{ width: stats.spend_usd / peak * 100 + "%" }} /></div>
            </div>
            <div>{each != null ? money(each) : stats.reserved ? "Pending" : "—"}<small>per {unit}</small></div>
          </div>;
        })}
      </section>;
    })}
    {!stats.length && <h2>No generation charges yet</h2>}
    {other.length > 0 && <section><h2>Other charges</h2>
      {other.map(([key, row]) => <div key={key} className="report-line"><span>{reviewName(key)}</span>{money(row.spend_usd)}</div>)}
    </section>}
    {!!data.spend_trend.length && <section><h2>Recent weeks with charges</h2>
      {data.spend_trend.map(w => <div className="week-spend" key={w.week}>
        <span>{w.week}</span><div className="spend-line"><i style={{ width: w.spend_usd / maxWeek * 100 + "%" }} /></div>
        {money(w.spend_usd)}
      </div>)}
    </section>}
  </>;
}

function Samples({ prof, group, model }: { prof: string; group: Comparison; model: string }) {
  const cache = useQueryClient();
  const takes = group.results.filter(r => r.model === model);
  const [file, change] = useState(() => takes.find(t => t.accepted)?.file);
  const index = Math.max(0, takes.findIndex(t => t.file === file));
  const current = takes[index];
  const mark = useMutation({
    mutationFn: () => current.scene_id ?
      api.favoriteImage(prof, group.slug, current.scene_id, current.file, current.created_at, !current.accepted) :
      api.keepClip(prof, group.slug, current.clip_id!, !current.accepted, current),
    onSuccess: async () => {
      await Promise.all([["analytics", prof], ["project", prof, group.slug], ["quick-results", prof]].map(queryKey =>
        cache.invalidateQueries({ queryKey })));
    },
    retry: false, onError: error => toastError(error.message),
  });
  const cost = takes.reduce((sum, t) => sum + t.usd, 0);
  const selected = takes.filter(t => t.accepted).length;
  const pending = takes.some(t => t.state === "reserved");
  const url = media(prof, group.slug, current.file);
  return <article className="report-sample">
    <div className="report-line"><b>{reviewName(model)}</b><span>{money(cost)} total</span></div>
    <small>{selected} of {takes.length} selected · {pending ? "Receipt pending" : selected ?
      money(cost / selected) + " per selection" : "No selection yet"}</small>
    {group.kind === "image" ? <img src={url} alt={reviewName(model) + " result " + (index + 1)} /> :
      <video key={url} src={url + "#t=0.001"} controls muted playsInline preload="metadata" aria-label={reviewName(model) + " clip"} />}
    <div className="report-line">
      <span>{money(current.usd)} {current.state}</span>
      {takes.length > 1 && <button type="button" disabled={mark.isPending} onClick={() => change(takes[(index + 1) % takes.length].file)}
        aria-label={"Next take for " + reviewName(model)}>Take {index + 1} / {takes.length} →</button>}
      {(current.scene_id || current.clip_id) && <button type="button" aria-pressed={current.accepted}
        disabled={mark.isPending} onClick={() => mark.mutate()}>
        {current.scene_id ? (current.accepted ? "★ Favorite" : "☆ Favorite") : (current.accepted ? "Kept" : "Keep clip")}
      </button>}
    </div>
  </article>;
}

function MatchedRuns({ prof, groups }: { prof: string; groups: Comparison[] }) {
  const pair = useRef<HTMLDivElement>(null);
  const [selected, select] = useState("0");
  const group = groups[Number(selected)] ?? groups[0];
  if (!group) return <section><h2>No matching runs yet</h2>
    <p>Comparisons need two enabled models that support the same inputs. Open a paid result in a project and
      choose Details to check for another model. Previews and older takes without saved inputs are excluded.</p>
  </section>;
  const video = group.kind === "video";
  const details = [group.aspect, video ? group.seconds + "s" : group.references + (group.references === 1 ? " reference" : " references"),
    group.resolution, video && (group.frame_role === "none" ? "Text only" : group.frame_role === "start" ? "Start frame" : "Reference frame"),
    group.end_frame && "End frame", group.audio != null && (group.audio ? "Audio on" : "Audio off"), group.mask && "Mask"];
  return <section>
    <div className="report-line">
      <Picker label="Compare saved runs" value={selected} onChange={select}
        options={groups.map((g, i) => ({ value: String(i), label: (i+1) + ". " + g.name + " · " +
          (g.kind === "image" ? "Image" : "Clip") + " · " + g.results[0].created_at.slice(0, 10) }))} />
      <Link to={"/" + prof + (group.slug === "_quick" ? "/generate" : "/p/" + group.slug)}>Open {group.name} →</Link>
    </div>
    <p>Same submitted prompt and files · {details.filter(Boolean).join(" · ")}<br />
      Only these completed results are included. Deleted takes and failed attempts still count under Models.</p>
    {video && <button className="play-pair" onClick={() => {
      const clips = Array.from(pair.current?.querySelectorAll("video") ?? []);
      Promise.all(clips.map(clip => { clip.currentTime = 0; return clip.play(); })).catch(() => {
        clips.forEach(clip => clip.pause());
        toastError("Couldn’t play the clips together. Try the individual controls.");
      });
    }}>Play clips together</button>}
    <div ref={pair} className="report-pair" key={group.slug + group.results[0].file}>
      {[...new Set(group.results.map(r => r.model))].map(model =>
        <Samples key={model} prof={prof} group={group} model={model} />)}
    </div>
  </section>;
}

function cents(value: string) {
  if (!/^(?:\d{1,9}(?:\.\d{0,2})?|\.\d{1,2})$/.test(value.trim())) return null;
  return Math.round(Number(value) * 100);
}

function Margin({ terms, spend }: { terms: ProjectFees; spend: number }) {
  const net = (terms.fee_cents - terms.expenses_cents) / 100 - spend;
  return <span title={money(net)} className={net < 0 ? "loss" : "profit"}>{display(net)}
    {terms.fee_cents > 0 && " · " + (net * 10000 / terms.fee_cents).toFixed(1) + "% margin"}</span>;
}

function FeeEditor({ prof, project, close, refresh }: {
  prof: string; project: ProjectCost; close: () => void; refresh: () => Promise<unknown>;
}) {
  const [fee, setFee] = useState(project.terms ? dollars(project.terms.fee_cents) : "");
  const [expenses, setExpenses] = useState(dollars(project.terms?.expenses_cents ?? 0));
  const fee_cents = cents(fee), expenses_cents = cents(expenses);
  const valid = fee_cents != null && expenses_cents != null;
  const save = useMutation({
    mutationFn: (terms: ProjectFees | null) => api.updateFees(prof, project, terms),
    onSuccess: async () => { await refresh(); close(); }, retry: false,
  });
  return <form className="project-fees" onSubmit={event => {
    event.preventDefault();
    if (valid && !save.isPending) save.mutate({ fee_cents, expenses_cents });
  }}>
    <label>Client fee (USD)<input autoFocus value={fee} inputMode="decimal" placeholder="0.00" required
      onChange={e => setFee(e.target.value)} /></label>
    <label>Other costs (USD)<input value={expenses} inputMode="decimal" required
      onChange={e => setExpenses(e.target.value)} /></label>
    <div aria-live="polite">{valid ? <>Projected profit <Margin terms={{ fee_cents, expenses_cents }} spend={project.spend_usd} /></> :
      "Use positive amounts or zero, with up to two decimal places."}</div>
    <div className="fee-actions">
      <button className="primary" disabled={!valid || save.isPending}>Save</button>
      <button type="button" disabled={save.isPending} onClick={close}>Cancel</button>
      {project.terms && <button type="button" disabled={save.isPending} onClick={() => save.mutate(null)}>Clear fee and costs</button>}
    </div>
    {save.error && <p role="alert">{save.error.message}</p>}
  </form>;
}

function Projects({ prof, data, refresh }: { prof: string; data: ProfileAnalytics; refresh: () => Promise<unknown> }) {
  const [editing, edit] = useState<ProjectCost | null>(null);
  const rows = data.project_costs;
  const priced = rows.filter(r => r.terms);
  const spend = priced.reduce((sum, row) => sum + row.spend_usd, 0);
  const fees = priced.reduce((sum, row) => sum + row.terms!.fee_cents, 0);
  const expenses = priced.reduce((sum, row) => sum + row.terms!.expenses_cents, 0);
  const owner = rows.some(r => "terms" in r);
  return <>
    {owner && <p>Only you can view or edit client fees and other costs, including your time.
      Projected profit deducts those costs and all recorded generation charges, including estimates and holds.</p>}
    {!!priced.length && <section>
      <div className="report-line"><h2>Client work · {priced.length} {priced.length === 1 ? "project" : "projects"} with fees</h2>
        <b>Projected profit <Margin terms={{ fee_cents: fees, expenses_cents: expenses }} spend={spend} /></b></div>
      <p>{money(fees / 100)} in fees − {money(expenses / 100)} other costs − {money(spend)} generation.
        {" "}{money(data.total_spend_usd - spend)} in generation costs outside these projects.</p>
    </section>}
    {!rows.length && <p>Create a project to track its costs here.</p>}
    {rows.map(row => <article className="project-balance" key={row.slug}>
      <div className="report-line">
        <Link to={"/" + prof + (row.slug === "_quick" ? "/generate" : "/p/" + row.slug)}>{row.name} →</Link>
        <span>{money(row.spend_usd)} generation{row.reserved > 0 && " · " + money(row.reserved) + " pending"}</span>
        {row.terms && <span>{money(row.terms.fee_cents / 100)} fee · {money(row.terms.expenses_cents / 100)} other costs</span>}
        {row.terms && <Margin terms={row.terms} spend={row.spend_usd} />}
        {"terms" in row && <button disabled={!!editing} onClick={() => edit(row)}>{row.terms ? "Edit fee" : "Add fee"}</button>}
      </div>
      {editing?.slug === row.slug && <FeeEditor prof={prof} project={editing} refresh={refresh} close={() => edit(null)} />}
    </article>)}
    {rows.some(row => row.slug === "_quick") && <p>Quick Generate charges stay with Quick Generate when you copy a result into a project.</p>}
  </>;
}

export default function Analytics() {
  const { prof = "" } = useParams();
  const { user } = useAuth();
  return <Report key={prof + user?.id} prof={prof} account={user?.id} />;
}

function Report({ prof, account }: { prof: string; account?: string }) {
  const [tab, setTab] = useState("Models");
  const [scope, setScope] = useState("");
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["analytics", prof, account, "report"], queryFn: () => api.profileAnalytics(prof, true),
    gcTime: 0, staleTime: 0, retry: false,
  });
  const slug = tab === "Models" ? data?.project_costs.find(row => row.slug === scope)?.slug : undefined;
  const project = useQuery({
    queryKey: ["analytics", prof, account, "model-results", slug],
    queryFn: () => api.projectAnalytics(prof, slug!),
    enabled: !!slug, gcTime: 0, staleTime: 0, retry: false,
  });
  const refreshing = isFetching || project.isFetching;
  if (isLoading) return <p role="status">Checking generation history…</p>;
  if (error || !data) return <p role="alert">Couldn’t load costs. <button onClick={() => refetch()}>Try again</button></p>;
  const total = (state: "confirmed" | "estimated" | "reserved") =>
    money(Object.values(data.models).reduce((sum, s) => sum + s[state], 0));
  const clips = data.total_clips - Object.values(data.models).reduce((sum, s) => sum + s.clips_failed, 0);
  return <div className="cost-report">
    <header className="report-line"><h1>Generation costs</h1>
      <button disabled={refreshing} onClick={() => { void refetch(); if (slug) void project.refetch(); }}>{refreshing ? "Refreshing…" : "Refresh"}</button></header>
    <div className="report-totals">
      <div><small>Profile total · USD</small><strong title={money(data.total_spend_usd)}>{display(data.total_spend_usd)}</strong></div>
      <div><small>Images favorited</small><strong>{data.total_favorites} <i>/ {data.total_images}</i></strong></div>
      <div><small>Clips kept</small><strong>{data.total_kept} <i>/ {clips}</i></strong></div>
    </div>
    <p>{total("confirmed")} confirmed · {total("estimated")} estimated · {total("reserved")} reserved
      {data.deleted_usd > 0 && " · " + money(data.deleted_usd) + " from deleted projects"}</p>
    <div className="report-tabs" role="group" aria-label="Cost views">
      {["Models", "Comparisons", "Projects"].map(t =>
        <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t}</button>)}
    </div>
    {tab === "Models" ? <>
      {data.project_costs.length > 0 && <div className="report-line">
        <h2>Cost per selected result</h2>
        <Picker label="Filter model costs by project" value={slug ?? ""} onChange={setScope}
          options={[{ value: "", label: "All projects" },
            ...data.project_costs.map(row => ({ value: row.slug, label: row.name }))]} />
      </div>}
      {!slug ? <ModelResults data={data} /> : project.isError ?
        <p role="alert">Couldn’t load this project’s costs. <button onClick={() => project.refetch()}>Try again</button></p> :
        project.data ? <ModelResults data={project.data} /> : <p role="status">Checking project costs…</p>}
    </> : tab === "Comparisons" ?
      <MatchedRuns prof={prof} groups={data.comparisons} /> :
      <Projects prof={prof} data={data} refresh={refetch} />}
    {data.project_costs.some(r => "terms" in r) && <CostHistory prof={prof} />}
  </div>;
}
