/** Sales as rows that open them: in the list and in the patient record. */
import { longDate } from "../../../common/dates";
import { pesos } from "../../../shared/money";
import { balanceText } from "../domain";
import type { SaleSummary } from "../use-cases";
import "./sales.css";

const TONES: Partial<Record<SaleSummary["status"], string>> = { "En proceso": "warn", Listo: "info", Entregado: "ok", Cancelado: "alert" };

export function SaleRows({ sales, current, title }: {
  sales: SaleSummary[];
  current?: string;
  /** Who it is, where the row does not already belong to someone. */
  title?: (sale: SaleSummary) => string;
}) {
  return (
    <ul className="rows sale-rows">
      {sales.map((s) => (
        <li key={s.id}>
          <a href={`#venta/${s.id}`} aria-current={s.id === current ? "true" : undefined}>
            <span className="sale-text">
              <b>{title ? title(s) : `Venta ${s.folio}`}</b>
              <span className="meta">
                {title && <span>{s.folio}</span>}
                <span>{longDate(s.date)}</span>
              </span>
              <span className="ui-tag sale-status" data-tone={TONES[s.status]}>{s.status}</span>
            </span>
            <span className="sale-figures">
              <b>{pesos(s.total)}</b>
              <span className={s.overdue ? "alert" : undefined}>{balanceText(s)}</span>
              {s.overdue > 0 && <span className="ui-tag" data-tone="alert">Vencida</span>}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}
