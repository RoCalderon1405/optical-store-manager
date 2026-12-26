/** The addresses of what is seen once unlocked. */
export const SETTINGS = "#configuracion";
export const BACKUP = "#respaldo";
export const INVENTORY = "#inventario";
export const SALES = "#ventas";
export const MONEY = "#dinero";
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
export type SalesRoute = { page: SalePage; id?: string; examId?: undefined };
export const isSalesRoute = (route: Route): route is SalesRoute => /^(sale|warranty)/.test(route.page);

export type InventoryRoute = { page: "inventory" | "import" | "product-new" | "product" | "product-edit" | "movement"; id?: string; examId?: undefined };
export const isInventoryRoute = (route: Route): route is InventoryRoute => /^(inventory|import|product|movement)/.test(route.page);

export type MoneyPage = "expenses" | "expense-new" | "expense" | "expense-edit" | "fixed-list" | "fixed-new" | "fixed" | (typeof FIXED_PAGES)[keyof typeof FIXED_PAGES];
/** `id` is the expense's on "expense" pages and the fixed expense's on "fixed" ones. */
export type MoneyRoute = { page: MoneyPage; id?: string; examId?: undefined };
export const isMoneyRoute = (route: Route): route is MoneyRoute => /^(expense|fixed)/.test(route.page);

export type Route =
  | { page: "home" | "new" | "settings" | "backup"; id?: undefined; examId?: undefined }
  | InventoryRoute
  | SalesRoute
  | MoneyRoute
  | { page: "record" | "edit" | "exam"; id: string; examId?: string };

/** Nothing when the hash is not an address of ours. */
export function parseRoute(hash: string): Route | undefined {
  if (!hash) return { page: "home" };
  if (hash === SETTINGS) return { page: "settings" };
  if (hash === BACKUP) return { page: "backup" };
  if (hash === "#paciente-nuevo") return { page: "new" };
  if (hash === INVENTORY) return { page: "inventory" };
  if (hash === "#inventario/importar") return { page: "import" };
  if (hash === "#producto-nuevo") return { page: "product-new" };
  if (hash === SALES) return { page: "sales" };
  if (hash === MONEY) return { page: "expenses" };
  if (hash === "#dinero/gasto-nuevo") return { page: "expense-new" };
  if (hash === "#dinero/fijos") return { page: "fixed-list" };
  if (hash === "#dinero/fijo-nuevo") return { page: "fixed-new" };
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

/** The address on screen; an unknown one is cleared and shows home. */
export function readRoute(): Route {
  const route = parseRoute(location.hash);
  if (route) return route;
  history.replaceState(history.state, "", location.pathname);
  return { page: "home" };
}
