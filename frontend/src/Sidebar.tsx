import { createContext as createWorkContext, type Context } from "./api";
import { AddForm } from "./controls";
import { Icon, type IconName } from "./icons";
import { href, type Route } from "./route";
import { useApp, useWrite } from "./store";
import { useTheme, type ThemeChoice } from "./theme";

const VIEWS: { route: Route; label: string; icon: IconName }[] = [
  { route: { page: "inbox" }, label: "Inbox", icon: "inbox" },
  { route: { page: "due" }, label: "Due", icon: "calendar" },
  { route: { page: "waiting" }, label: "Waiting", icon: "hourglass" },
  { route: { page: "done" }, label: "Done today", icon: "checkCircle" },
];

const TOOLS: { route: Route; label: string; icon: IconName }[] = [
  { route: { page: "study" }, label: "Study", icon: "timer" },
  { route: { page: "reports" }, label: "Reports", icon: "chart" },
  { route: { page: "backups" }, label: "Backups", icon: "cloud" },
];

const THEMES: { value: ThemeChoice; label: string; icon: IconName }[] = [
  { value: "light", label: "Light", icon: "sun" },
  { value: "dark", label: "Dark", icon: "moon" },
  { value: "system", label: "System", icon: "monitor" },
];

/** Light, dark, or follow Windows (ADR 0011). */
function ThemeSwitch() {
  const [theme, setTheme] = useTheme();
  return (
    <fieldset className="segmented theme-switch">
      <legend className="visually-hidden">Theme</legend>
      <div className="segmented-track">
        {THEMES.map((option) => (
          <label key={option.value} className={theme === option.value ? "selected" : ""}>
            <input
              type="radio"
              name="theme"
              value={option.value}
              checked={theme === option.value}
              onChange={(event) => {
                const box = event.currentTarget.parentElement!.getBoundingClientRect();
                setTheme(option.value, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
              }}
            />
            <Icon name={option.icon} size={15} />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Sidebar({ route }: { route: Route }) {
  const { contexts, projects } = useApp();
  const write = useWrite();
  const current = href(route);

  const link = (target: Route, label: string, icon?: IconName) => (
    <a href={href(target)} className="nav-link" aria-current={href(target) === current ? "page" : undefined}>
      {icon ? <Icon name={icon} size={18} /> : <span className="bullet" aria-hidden="true" />}
      <span className="nav-label">{label}</span>
    </a>
  );

  const contextItem = (context: Context) => {
    const own = projects.filter((p) => p.context_id === context.id && !p.archived_at);
    return (
      <li key={context.id}>
        {link({ page: "context", id: context.id }, context.name, "layers")}
        {!context.archived_at && own.length > 0 && (
          <ul className="projects">
            {own.map((p) => (
              <li key={p.id}>{link({ page: "project", id: p.id }, p.name)}</li>
            ))}
          </ul>
        )}
      </li>
    );
  };

  const archived = contexts.filter((context) => context.archived_at);

  return (
    <nav className="sidebar" aria-label="Views, contexts and projects">
      <a className="brand" href={href({ page: "inbox" })}>
        <span className="brand-mark">
          <Icon name="spark" size={16} />
        </span>
        <span>Personal web app</span>
      </a>
      <ul className="nav-group">
        {VIEWS.map((view) => (
          <li key={view.label}>{link(view.route, view.label, view.icon)}</li>
        ))}
      </ul>
      <h2>Contexts</h2>
      <ul className="tree">{contexts.filter((context) => !context.archived_at).map(contextItem)}</ul>
      <AddForm label="New context" onAdd={(name) => write(() => createWorkContext(name))} />
      {archived.length > 0 && (
        <details className="archived">
          <summary>
            <Icon name="chevronRight" size={14} />
            Archived contexts
          </summary>
          <ul className="tree">{archived.map(contextItem)}</ul>
        </details>
      )}
      <h2>Tools</h2>
      <ul className="nav-group">
        {TOOLS.map((tool) => (
          <li key={tool.label}>{link(tool.route, tool.label, tool.icon)}</li>
        ))}
      </ul>
      <ThemeSwitch />
    </nav>
  );
}
