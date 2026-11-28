import { Brand } from "@/components/brand";

// Loading placeholder in the workspace layout (menu, top bar, cards), so a navigation keeps
// the page frame instead of swapping it for a full-screen spinner.
export function WorkspaceSkeleton({ label }: { label: string }) {
  return (
    <div className="dashboard-page workspace-skeleton" aria-busy="true">
      <div className="dashboard-layout">
        <aside className="dashboard-sidebar" aria-hidden="true">
          <div className="sidebar__inner">
            <div className="sidebar__brand-wrap"><Brand tone="dark" /></div>
            <div className="sidebar__section">{[0, 1, 2, 3].map((item) => <span className="skeleton skeleton--nav" key={item} />)}</div>
          </div>
        </aside>
        <div className="dashboard-main">
          <header className="dashboard-topbar" aria-hidden="true"><div className="dashboard-topbar__inner"><span className="skeleton skeleton--pill" /><span className="skeleton skeleton--avatar" /></div></header>
          <main className="dashboard-content">
            <div className="dashboard-content__inner">
              <p className="sr-only" role="status">{label}</p>
              <div aria-hidden="true">
                <span className="skeleton skeleton--eyebrow" />
                <span className="skeleton skeleton--title" />
                <span className="skeleton skeleton--text" />
                <span className="skeleton skeleton--summary" />
                <div className="skeleton-grid"><span className="skeleton skeleton--card" /><span className="skeleton skeleton--card" /></div>
              </div>
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
