// Small pieces shared by Home and the pages.

import { useState, type ReactNode, type FormEvent } from "react";

import { Icon, type IconName } from "./icons";

/** Marks an element that morphs into its twin on the next page, such as a tile's icon into the
 * list's icon (ADR 0011). `key` names the page it belongs to; route.ts gives a transition name only
 * to the pair whose key matches the navigation, so nothing else is lifted out of the page. */
export function shared(key: string, part: "icon" | "title"): { "data-vt-key": string; "data-vt-name": string } {
  return { "data-vt-key": key, "data-vt-name": `vt-${part}-${key}` };
}

/** Where a page's back button leads: the level above, as in iOS navigation (ADR 0011). */
export type Back = { href: string; label: string };

function BackLink({ back }: { back: Back }) {
  return (
    <a className="back-link" href={back.href}>
      <Icon name="chevronLeft" size={16} />
      {back.label}
    </a>
  );
}

/** A page's back button, icon, title and one-line description. `vt` names the icon and title
 * for the morph from the block that opened the page. */
export function PageHeader(props: { icon: IconName; title: string; back?: Back; vt?: string; children?: ReactNode }) {
  const { icon, title, back, vt, children } = props;
  return (
    <>
      {back && <BackLink back={back} />}
      <header className="page-header">
        <span className="page-icon" {...(vt ? shared(vt, "icon") : {})}>
          <Icon name={icon} size={22} />
        </span>
        <div>
          <h1 {...(vt ? shared(vt, "title") : {})}>{title}</h1>
          {children && <p className="hint">{children}</p>}
        </div>
      </header>
    </>
  );
}

/** Placeholder bars while the first load runs. */
export function Loading({ rows = 3 }: { rows?: number }) {
  return (
    <div className="skeleton" role="status">
      <span className="visually-hidden">Loading…</span>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className="skeleton-bar" />
      ))}
    </div>
  );
}

/** One text field and a button; clears itself when `onAdd` succeeds. */
export function AddForm({ label, onAdd }: { label: string; onAdd: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed && (await onAdd(trimmed))) setName("");
  }

  return (
    <form className="add-form" onSubmit={submit}>
      <input aria-label={label} placeholder={label} value={name} onChange={(event) => setName(event.target.value)} />
      <button type="submit" disabled={!name.trim()}>
        <Icon name="plus" size={16} />
        Add
      </button>
    </form>
  );
}

/** A page heading with a Rename button that turns it into a text field. */
export function EditableTitle(props: {
  icon: IconName;
  name: string;
  back: Back;
  vt: string;
  onRename: (name: string) => Promise<boolean>;
}) {
  const { icon, name, back, vt, onRename } = props;
  const [draft, setDraft] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = draft?.trim();
    if (!trimmed || trimmed === name || (await onRename(trimmed))) setDraft(null);
  }

  const badge = (
    <span className="page-icon" {...shared(vt, "icon")}>
      <Icon name={icon} size={22} />
    </span>
  );

  if (draft === null) {
    return (
      <>
        <BackLink back={back} />
        <div className="page-header title-row">
          {badge}
          <h1 {...shared(vt, "title")}>{name}</h1>
          <button
            type="button"
            className="ghost icon-button"
            aria-label="Rename"
            title="Rename"
            onClick={() => setDraft(name)}
          >
            <Icon name="pencil" size={16} />
          </button>
        </div>
      </>
    );
  }
  return (
    <>
      <BackLink back={back} />
      <form className="page-header title-row" onSubmit={submit}>
        {badge}
        <input
          className="title-input"
          aria-label="Name"
          autoFocus
          required
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button type="submit" className="primary">
          Save
        </button>
        <button type="button" onClick={() => setDraft(null)}>
          Cancel
        </button>
      </form>
    </>
  );
}

/** A notes field with a Save button that appears once the text changes. */
export function NotesEditor({ notes, onSave }: { notes: string | null; onSave: (notes: string | null) => Promise<boolean> }) {
  const [draft, setDraft] = useState(notes ?? "");
  const changed = draft !== (notes ?? "");

  async function submit(event: FormEvent) {
    event.preventDefault();
    await onSave(draft.trim() || null);
  }

  return (
    <form className="notes" onSubmit={submit}>
      <textarea
        aria-label="Project notes"
        placeholder="Project notes"
        rows={3}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
      {changed && (
        <div className="actions pop-in">
          <button type="submit" className="primary">
            Save notes
          </button>
          <button type="button" onClick={() => setDraft(notes ?? "")}>
            Discard
          </button>
        </div>
      )}
    </form>
  );
}
