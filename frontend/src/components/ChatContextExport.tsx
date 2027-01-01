import { useState } from "react";
import { buildChatContext } from "../chatContext";
import type { ProfileDoc } from "../types";

export default function ChatContextExport({ profile }: { profile: ProfileDoc }) {
  const [draft, setDraft] = useState<string | null>(null);
  function download() {
    if (draft === null || !draft.trim()) return;
    const url = URL.createObjectURL(new Blob([draft], { type: "text/markdown;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "amesroom-creative-context.md";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <section>
    <h2>ChatGPT context</h2>
    <p className="muted">Prepare a text snapshot of this profile's saved creative direction and preferred aspect ratio. Review and remove confidential text before sharing it. No assets, projects or account data are included automatically.</p>
    {draft === null ? (
      <button className="ghost" onClick={() => setDraft(buildChatContext(profile))}>
        Prepare context
      </button>
    ) : (
      <>
        <label>Review or edit export
          <textarea aria-label="ChatGPT context preview" style={{ width: "100%" }} rows={12}
            value={draft} onChange={event => setDraft(event.target.value)} />
        </label>
        <p className="muted">Download the file, then upload it into your ChatGPT Project. Replace the previous file when the direction changes. Nothing is sent to ChatGPT automatically.</p>
        <div className="row">
          <button disabled={!draft.trim()} onClick={download}>Download context</button>
          <button className="ghost" onClick={() => setDraft(null)}>Discard preview</button>
        </div>
      </>
    )}
  </section>;
}
