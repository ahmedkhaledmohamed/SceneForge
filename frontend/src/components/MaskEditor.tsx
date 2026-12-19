import { useCallback, useEffect, useRef, useState } from "react";

interface MaskEditorProps {
  imageUrl: string;
  onApply: (maskBlob: Blob) => void;
  onCancel: () => void;
  busy?: boolean;
}

export default function MaskEditor({ imageUrl, onApply, onCancel, busy }: MaskEditorProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const maskRef = useRef<HTMLCanvasElement>(null);
  const [painting, setPainting] = useState(false);
  const [brushSize, setBrushSize] = useState(30);
  const [erasing, setErasing] = useState(false);
  const [imgSize, setImgSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const maxW = Math.min(560, window.innerWidth - 60);
      const scale = maxW / img.width;
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      setImgSize({ w, h });

      const canvas = canvasRef.current;
      const mask = maskRef.current;
      if (!canvas || !mask) return;
      canvas.width = w;
      canvas.height = h;
      mask.width = img.width;
      mask.height = img.height;

      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(img, 0, 0, w, h);

      const mctx = mask.getContext("2d")!;
      mctx.fillStyle = "#000";
      mctx.fillRect(0, 0, img.width, img.height);
    };
    img.src = imageUrl;
  }, [imageUrl]);

  const draw = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (!painting) return;
      const canvas = canvasRef.current;
      const mask = maskRef.current;
      if (!canvas || !mask) return;

      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const scaleX = mask.width / canvas.width;
      const scaleY = mask.height / canvas.height;

      // Draw on visible canvas (semi-transparent overlay)
      const ctx = canvas.getContext("2d")!;
      ctx.globalCompositeOperation = erasing ? "destination-out" : "source-over";
      ctx.fillStyle = erasing ? "rgba(0,0,0,1)" : "rgba(0, 212, 255, 0.35)";
      ctx.beginPath();
      ctx.arc(x, y, brushSize / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = "source-over";

      // Draw on mask canvas (white = edit area)
      const mctx = mask.getContext("2d")!;
      mctx.fillStyle = erasing ? "#000" : "#fff";
      mctx.beginPath();
      mctx.arc(x * scaleX, y * scaleY, (brushSize / 2) * scaleX, 0, Math.PI * 2);
      mctx.fill();
    },
    [painting, brushSize, erasing],
  );

  const clearMask = () => {
    const canvas = canvasRef.current;
    const mask = maskRef.current;
    if (!canvas || !mask) return;

    // Redraw image
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const ctx = canvas.getContext("2d")!;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
    img.src = imageUrl;

    // Clear mask to black
    const mctx = mask.getContext("2d")!;
    mctx.fillStyle = "#000";
    mctx.fillRect(0, 0, mask.width, mask.height);
  };

  const handleApply = () => {
    const mask = maskRef.current;
    if (!mask) return;
    mask.toBlob((blob) => {
      if (blob) onApply(blob);
    }, "image/png");
  };

  return (
    <div
      className="lightbox"
      onClick={(e) => { if (e.target === e.currentTarget) onCancel(); }}
    >
      <div style={{ maxWidth: 600, width: "100%" }}>
        <div style={{ position: "relative" }}>
          <canvas
            ref={canvasRef}
            style={{
              width: imgSize.w || 560,
              borderRadius: 10,
              cursor: erasing ? "crosshair" : "cell",
              border: "1px solid var(--glass-border)",
              display: "block",
            }}
            onMouseDown={() => setPainting(true)}
            onMouseUp={() => setPainting(false)}
            onMouseLeave={() => setPainting(false)}
            onMouseMove={draw}
          />
          <canvas ref={maskRef} style={{ display: "none" }} />
        </div>

        <div className="row" style={{ marginTop: 12, justifyContent: "space-between" }}>
          <div className="row" style={{ gap: 10 }}>
            <button
              className={erasing ? "ghost" : ""}
              onClick={() => setErasing(false)}
              style={{ fontSize: "0.76rem" }}
            >
              Paint
            </button>
            <button
              className={erasing ? "" : "ghost"}
              onClick={() => setErasing(true)}
              style={{ fontSize: "0.76rem" }}
            >
              Erase
            </button>
            <button className="ghost" onClick={clearMask} style={{ fontSize: "0.76rem" }}>
              Clear
            </button>
          </div>

          <div className="row" style={{ gap: 8 }}>
            <span className="mono muted" style={{ fontSize: "0.68rem" }}>brush</span>
            <input
              type="range"
              min={5}
              max={80}
              value={brushSize}
              onChange={(e) => setBrushSize(Number(e.target.value))}
              style={{ width: 100 }}
            />
            <span className="mono muted" style={{ fontSize: "0.68rem" }}>{brushSize}px</span>
          </div>
        </div>

        <div className="row" style={{ marginTop: 12, justifyContent: "flex-end", gap: 10 }}>
          <button className="ghost" onClick={onCancel}>Cancel</button>
          <button onClick={handleApply} disabled={busy}>
            {busy ? "Applying..." : "Apply edit"}
          </button>
        </div>

        <p className="muted" style={{ fontSize: "0.72rem", marginTop: 8, textAlign: "center" }}>
          Paint over the area you want to change. The painted region will be regenerated.
        </p>
      </div>
    </div>
  );
}

const overlay: React.CSSProperties = {
  position: "absolute", inset: 0, width: "100%", height: "100%", mixBlendMode: "difference",
};

export function RegionMask({ source, mask, change }: {
  source: string; mask: string; change?: (mask: string) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [brush, setBrush] = useState(28);
  const [erase, setErase] = useState(false);
  const [ready, setReady] = useState(false);
  const initial = useRef(mask);
  const [cursor, setCursor] = useState({ x: .5, y: .5 });
  const [showCursor, setShowCursor] = useState(false);
  function keyboardPaint(event: React.KeyboardEvent<HTMLCanvasElement>) {
    if (!ready || !change || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(event.key)) return;
    event.preventDefault();
    setShowCursor(true);
    const el = event.currentTarget;
    const rect = el.getBoundingClientRect();
    const { x, y } = cursor;
    const step = event.shiftKey ? 1 : brush / 2;
    const dx = Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft");
    const dy = Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp");
    setCursor({
      x: Math.min(1, Math.max(0, x + dx * step / rect.width)),
      y: Math.min(1, Math.max(0, y + dy * step / rect.height)),
    });
    if (event.key !== " " || event.repeat) return;
    const ctx = el.getContext("2d")!;
    ctx.save();
    ctx.fillStyle = erase ? "black" : "white";
    ctx.beginPath();
    ctx.arc(x * el.width, y * el.height, brush * el.width / rect.width / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    change(el.toDataURL().split(",")[1]);
  }
  function load(image: HTMLImageElement) {
    const el = canvas.current;
    if (!el || image.naturalWidth * image.naturalHeight > 16_777_216) return;
    el.width = image.naturalWidth;
    el.height = image.naturalHeight;
    const ctx = el.getContext("2d")!;
    ctx.fillRect(0, 0, el.width, el.height);
    if (!initial.current) return setReady(true);
    const saved = new Image();
    saved.onload = () => {
      ctx.drawImage(saved, 0, 0);
      setReady(true);
    };
    saved.src = "data:image/png;base64," + initial.current;
  }
  function paint(event: React.PointerEvent<HTMLCanvasElement>) {
    const el = event.currentTarget;
    if (!ready || !event.isPrimary) return;
    const rect = el.getBoundingClientRect();
    const ctx = el.getContext("2d")!;
    const x = (event.clientX - rect.left) * el.width / rect.width;
    const y = (event.clientY - rect.top) * el.height / rect.height;
    if (event.type === "pointerdown") {
      el.setPointerCapture(event.pointerId);
      ctx.lineWidth = brush * el.width / rect.width;
      ctx.lineCap = ctx.lineJoin = "round";
      ctx.strokeStyle = erase ? "black" : "white";
      ctx.beginPath();
      ctx.moveTo(x, y);
    }
    if (!el.hasPointerCapture(event.pointerId)) return;
    ctx.lineTo(x, y);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y);
  }
  return <>
    <div style={{ position: "relative", width: "fit-content", maxWidth: "100%", isolation: "isolate", margin: "auto" }}>
      <img src={source} alt="Image to refine" onLoad={e => load(e.currentTarget)}
        style={{ display: "block", maxWidth: "100%", maxHeight: change ? "36vh" : "24vh" }} />
      {change ? <canvas ref={canvas} aria-label="Paint the region to edit. Move with arrows, hold Shift for smaller steps and press Space to apply."
        tabIndex={0} onKeyDown={keyboardPaint}
        onFocus={e => { if (e.currentTarget.matches(":focus-visible")) setShowCursor(true); }}
        onBlur={() => setShowCursor(false)}
        style={{ ...overlay, touchAction: "none", cursor: "crosshair" }}
        onPointerDown={e => { setShowCursor(false); paint(e); }} onPointerMove={paint}
        onLostPointerCapture={e => change(e.currentTarget.toDataURL().split(",")[1])} />
        : <img src={"data:image/png;base64," + mask} alt="Selected region" style={overlay} />}
      {showCursor && <span aria-hidden style={{
        position: "absolute", pointerEvents: "none", left: cursor.x * 100 + "%", top: cursor.y * 100 + "%",
        transform: "translate(-50%, -50%)", width: brush, height: brush, borderRadius: "50%",
        border: "2px solid white", outline: "1px solid black",
      }} />}
    </div>
    {change && <>
      <small>Use arrow keys to move the brush. Hold Shift for fine steps. Press Space to apply.</small>
      <label>Brush size<input type="range" min="4" max="96" value={brush}
        onChange={e => setBrush(Number(e.target.value))} /></label>
      <button type="button" aria-pressed={erase} onClick={() => setErase(!erase)}>{erase ? "Switch to brush" : "Erase"}</button>
      <button type="button" onClick={() => {
        const el = canvas.current!;
        el.getContext("2d")!.fillRect(0, 0, el.width, el.height);
        change("");
      }}>Clear</button>
    </>}
  </>;
}
