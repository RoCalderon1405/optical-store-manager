/** The views of "Dinero". Another module adds its own here and renders this on its pages. */
const VIEWS = [["#dinero", "Gastos"], ["#dinero/fijos", "Gastos fijos"], ["#dinero/caja", "Caja"], ["#dinero/cierres", "Cierres"]] as const;

export function MoneyNav({ current, onGo }: { current: (typeof VIEWS)[number][0]; onGo: (hash: string) => void }) {
  return (
    <nav className="subnav" aria-label="Dinero">
      {VIEWS.map(([hash, label]) => (
        <button key={hash} type="button" aria-current={current === hash ? "page" : undefined} onClick={() => onGo(hash)}>{label}</button>
      ))}
    </nav>
  );
}
