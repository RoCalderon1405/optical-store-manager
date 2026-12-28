/** The addresses of what is seen once unlocked. */
import { PRODUCT_LISTS, type ProductFilter } from "../modules/inventory/domain";
import { SALE_LISTS, type SaleFilter } from "../modules/sales/domain";
import { isDate } from "../shared/validation";

export const SETTINGS = "#configuracion";
export const BACKUP = "#respaldo";
export const PATIENTS = "#pacientes";
export const INVENTORY = "#inventario";
export const SALES = "#ventas";
export const MONEY = "#dinero";
export const AGENDA = "#agenda";
/** Years from 2000, as in the closings. */
const DAY_OF = /^#agenda\/(dia|semana)\/(2\d{3}-\d\d-\d\d)$/;
const APPOINTMENT_NEW = /^#cita-nueva(?:\/(2\d{3}-\d\d-\d\d))?(?:\/([0-9a-f-]{36}))?$/;
const APPOINTMENT = /^#cita\/([0-9a-f-]{36})(\/editar)?$/;

/**
 * On "agenda" pages `id` is the day, and without it today. On "appointment" ones it is the appointment's, except on
 * "appointment-new", where it is the patient it starts with and `date` the day.
 */
export type AgendaRoute = { page: "agenda-day" | "agenda-week" | "appointment-new" | "appointment" | "appointment-edit"; id?: string; date?: string; examId?: undefined };
export const isAgendaRoute = (route: Route): route is AgendaRoute => /^(agenda|appointment)/.test(route.page);
const PATIENT = /^#paciente\/([0-9a-f-]{36})(?:\/(editar|examen-nuevo|examen\/([0-9a-f-]{36})))?$/;

const PRODUCT = /^#producto\/([0-9a-f-]{36})(?:\/(editar|movimiento))?$/;

const EXPENSE = /^#dinero\/gasto\/([0-9a-f-]{36})(\/editar)?$/;
const FIXED = /^#dinero\/fijo\/([0-9a-f-]{36})(?:\/(editar|monto|pago))?$/;
const FIXED_PAGES = { editar: "fixed-edit", monto: "fixed-amount", pago: "fixed-pay" } as const;

const SALE_NEW = /^#venta-nueva(?:\/([0-9a-f-]{36}))?$/;
const SALE = /^#venta\/([0-9a-f-]{36})(?:\/(avance|pago|reembolso|devolucion|cancelar|garantia))?$/;

const SALE_PAGES = {
  avance: "sale-progress", pago: "sale-payment", reembolso: "sale-refund", devolucion: "sale-return", cancelar: "sale-cancel", garantia: "warranty",
} as const;
export type SalePage = "sales" | "sale-new" | "sale" | (typeof SALE_PAGES)[keyof typeof SALE_PAGES];
/** `id` is the sale's, except on "sale-new", where it is the patient the sale starts with. */
export type SalesRoute = { page: SalePage; id?: string; examId?: undefined; filter?: SaleFilter };
export const isSalesRoute = (route: Route): route is SalesRoute => /^(sale|warranty)/.test(route.page);

export type InventoryRoute = { page: "inventory" | "import" | "product-new" | "product" | "product-edit" | "movement"; id?: string; examId?: undefined; filter?: ProductFilter };
export const isInventoryRoute = (route: Route): route is InventoryRoute => /^(inventory|import|product|movement)/.test(route.page);

export type MoneyPage = "expenses" | "expense-new" | "expense" | "expense-edit" | "fixed-list" | "fixed-new" | "fixed" | (typeof FIXED_PAGES)[keyof typeof FIXED_PAGES];
/** `id` is the expense's on "expense" pages and the fixed expense's on "fixed" ones. */
export type MoneyRoute = { page: MoneyPage; id?: string; examId?: undefined };
/** "cash" pages are the drawer; on "closing" ones `id` is a day of the week or the month, and without it the current week. */
export type ClosingsRoute = { page: "cash" | "cash-movement" | "cash-count" | "closings" | "closing-week" | "closing-month"; id?: string; examId?: undefined };
export const isClosingsRoute = (route: Route): route is ClosingsRoute => /^(cash|closing)/.test(route.page);
/** Everything under "Dinero". */
export const isMoneyRoute = (route: Route): route is MoneyRoute | ClosingsRoute => /^(expense|fixed|cash|closing)/.test(route.page);

const CASH_PAGES = { "#dinero/caja": "cash", "#dinero/caja/movimiento": "cash-movement", "#dinero/caja/conteo": "cash-count" } as const;
/** Years from 2000: anything else is a mistyped address. */
const CLOSING = /^#dinero\/cierres\/(?:semana\/(2\d{3}-\d\d-\d\d)|mes\/(2\d{3}-\d\d))$/;

export type Route =
  | { page: "home" | "patients" | "new" | "settings" | "backup"; id?: undefined; examId?: undefined }
  | AgendaRoute
  | InventoryRoute
  | SalesRoute
  | MoneyRoute
  | ClosingsRoute
  | { page: "record" | "edit" | "exam"; id: string; examId?: string };

/** Nothing when the hash is not an address of ours. */
export function parseRoute(hash: string): Route | undefined {
  if (!hash) return { page: "home" };
  if (hash === SETTINGS) return { page: "settings" };
  if (hash === BACKUP) return { page: "backup" };
  if (hash === AGENDA) return { page: "agenda-day" };
  const agenda = DAY_OF.exec(hash);
  if (agenda) return isDate(agenda[2]!) ? { page: agenda[1] === "dia" ? "agenda-day" : "agenda-week", id: agenda[2] } : undefined;
  const booking = APPOINTMENT_NEW.exec(hash);
  if (booking) return booking[1] && !isDate(booking[1]) ? undefined : { page: "appointment-new", id: booking[2], date: booking[1] };
  const appointment = APPOINTMENT.exec(hash);
  if (appointment) return { page: appointment[2] ? "appointment-edit" : "appointment", id: appointment[1] };
  if (hash === PATIENTS) return { page: "patients" };
  if (hash === "#paciente-nuevo") return { page: "new" };
  if (hash === INVENTORY) return { page: "inventory" };
  for (const [filter, address] of Object.entries(PRODUCT_LISTS)) if (hash === address) return { page: "inventory", filter: filter as ProductFilter };
  if (hash === "#inventario/importar") return { page: "import" };
  if (hash === "#producto-nuevo") return { page: "product-new" };
  if (hash === SALES) return { page: "sales" };
  for (const [filter, address] of Object.entries(SALE_LISTS)) if (hash === address) return { page: "sales", filter: filter as SaleFilter };
  if (hash === MONEY) return { page: "expenses" };
  if (hash === "#dinero/gasto-nuevo") return { page: "expense-new" };
  if (hash === "#dinero/fijos") return { page: "fixed-list" };
  if (hash === "#dinero/fijo-nuevo") return { page: "fixed-new" };
  if (Object.hasOwn(CASH_PAGES, hash)) return { page: CASH_PAGES[hash as keyof typeof CASH_PAGES] };
  if (hash === "#dinero/cierres") return { page: "closings" };
  const closing = CLOSING.exec(hash);
  if (closing) {
    const [, week, month] = closing;
    if (!isDate(week ?? `${month}-01`)) return undefined;
    return week ? { page: "closing-week", id: week } : { page: "closing-month", id: month };
  }
  const expense = EXPENSE.exec(hash);
  if (expense) return { page: expense[2] ? "expense-edit" : "expense", id: expense[1] };
  const fixed = FIXED.exec(hash);
  if (fixed) return { page: fixed[2] ? FIXED_PAGES[fixed[2] as keyof typeof FIXED_PAGES] : "fixed", id: fixed[1] };
  const newSale = SALE_NEW.exec(hash);
  if (newSale) return { page: "sale-new", id: newSale[1] };
  const sale = SALE.exec(hash);
  if (sale) return { page: sale[2] ? SALE_PAGES[sale[2] as keyof typeof SALE_PAGES] : "sale", id: sale[1] };
  const product = PRODUCT.exec(hash);
  if (product) return { page: !product[2] ? "product" : product[2] === "editar" ? "product-edit" : "movement", id: product[1]! };
  const patient = PATIENT.exec(hash);
  if (!patient) return undefined;
  const [, id, rest, examId] = patient;
  return { page: !rest ? "record" : rest === "editar" ? "edit" : "exam", id: id!, examId };
}

/** The address on screen; an unknown one is cleared and shows Inicio. */
export function readRoute(): Route {
  const route = parseRoute(location.hash);
  if (route) return route;
  history.replaceState(history.state, "", location.pathname);
  return { page: "home" };
}
