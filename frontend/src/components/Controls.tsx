import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import Icon from "./Icon";

type Option = { value: string; label: string; detail?: string };

export function Picker({ label, value, options, onChange, disabled, className = "" }: {
  label: string; value: string; options: Option[]; onChange: (value: string) => void;
  disabled?: boolean; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDialogElement>(null);
  const id = useId();
  const index = options.findIndex(item => item.value === value);
  const current = options[index];

  function dismiss() {
    panel.current?.close();
    trigger.current?.focus({ preventScroll: true });
    setOpen(false);
  }

  useLayoutEffect(() => {
    const menu = panel.current;
    const button = trigger.current;
    if (!open || !menu || !button) return;
    const position = () => {
      const rect = button.getBoundingClientRect();
      const width = Math.max(224, rect.width);
      menu.style.setProperty("--picker-width", width + "px");
      const left = Math.max(12, Math.min(rect.left, innerWidth - menu.offsetWidth - 12));
      const above = innerHeight - rect.bottom < menu.offsetHeight + 16 && rect.top > innerHeight - rect.bottom;
      const top = above ? rect.top - menu.offsetHeight - 6 : rect.bottom + 6;
      menu.style.setProperty("--picker-left", left + "px");
      menu.style.setProperty("--picker-top", Math.max(8, Math.min(top, innerHeight - menu.offsetHeight - 8)) + "px");
    };
    menu.showModal();
    position();
    const selected = menu.querySelector<HTMLElement>('[aria-selected="true"]') ?? menu.querySelector<HTMLElement>('[role="option"]');
    selected?.focus({ preventScroll: true });
    selected?.scrollIntoView({ block: "nearest" });
    window.addEventListener("resize", position);
    return () => {
      window.removeEventListener("resize", position);
      menu.close();
    };
  }, [open]);

  return <>
    <button ref={trigger} className={"picker-trigger " + className} aria-label={label}
      type="button" aria-haspopup="listbox" disabled={disabled || !options.length}
      aria-controls={open ? id : undefined} aria-expanded={open}
      onKeyDown={event => {
        if (["ArrowUp", "ArrowDown"].includes(event.key)) {
          event.preventDefault();
          setOpen(true);
        }
      }}
      onClick={() => setOpen(true)}>
      <span>{current?.label ?? label}</span><Icon name="down" size={14} />
    </button>
    {open && <dialog ref={panel} className="picker-panel" aria-label={label}
      onCancel={event => { event.preventDefault(); event.stopPropagation(); dismiss(); }}
      onClose={event => event.stopPropagation()}
      onClick={event => { if (event.target === event.currentTarget) dismiss(); }}>
      <div>
        <div className="picker-heading">{label}
          <button type="button" aria-label="Close options" onClick={dismiss}><Icon name="close" /></button>
        </div>
        <div id={id} role="listbox" aria-label={label} onKeyDown={event => {
          const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]'));
          const active = buttons.findIndex(b => b === document.activeElement);
          const last = buttons.length - 1;
          const next: Record<string, number> = {ArrowUp: Math.max(0, active - 1), ArrowDown: Math.min(last, active + 1), Home: 0, End: last};
          if (event.key in next) {
            event.preventDefault();
            buttons[next[event.key]]?.focus();
          }
        }}>
          {options.map((item, i) => <button key={item.value} type="button" role="option"
            aria-selected={i === index} tabIndex={i === Math.max(0, index) ? 0 : -1} disabled={disabled}
            onClick={() => {
              dismiss();
              if (value !== item.value) onChange(item.value);
            }}>
            <span>{item.label}{item.detail && <small>{item.detail}</small>}</span>
            {i === index && <Icon name="check" />}
          </button>)}
        </div>
      </div>
    </dialog>}
  </>;
}

type Decision = {
  title: string; detail: string; accept: string; destructive?: boolean;
  field?: {label: string; initial?: string}; apply: (value: string) => void;
};

export function useDecision() {
  const [choice, ask] = useState<Decision | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const description = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!choice || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [choice]);

  return {
    ask,
    dialog: choice && <dialog ref={ref} className="decision" aria-labelledby={heading} aria-describedby={description}
      onCancel={event => { event.stopPropagation(); ask(null); }} onClose={event => event.stopPropagation()}>
      <form onSubmit={event => {
        event.stopPropagation();
        event.preventDefault();
        const value = String(new FormData(event.currentTarget).get("value") ?? "").trim();
        if (choice.field && !value) return;
        ask(null);
        choice.apply(value);
      }}>
      <h2 id={heading}>{choice.title}</h2>
      <p id={description}>{choice.detail}</p>
      {choice.field && <label>{choice.field.label}<input autoFocus required name="value" defaultValue={choice.field.initial} /></label>}
      <div className="dialog-actions">
        <button type="button" autoFocus={!choice.field} className="ghost" onClick={() => ask(null)}>Cancel</button>
        <button type="submit" className={choice.destructive ? "danger" : "action"}>{choice.accept}</button>
      </div>
      </form>
    </dialog>,
  };
}
