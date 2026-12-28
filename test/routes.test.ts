import { expect, test } from "vitest";
import { isAgendaRoute, isClosingsRoute, isInventoryRoute, isMoneyRoute, isSalesRoute, parseRoute } from "../src/app/routes";

const id = "0f8b7c1e-2a3d-4e5f-9a6b-1c2d3e4f5a6b";
const examId = "7a1b2c3d-4e5f-4a6b-8c9d-0e1f2a3b4c5d";

test("each address shows its page, and an unknown one shows none", () => {
  expect(parseRoute("")).toEqual({ page: "home" });
  expect(parseRoute("#pacientes")).toEqual({ page: "patients" });
  expect(parseRoute("#pacientes/otra")).toBeUndefined();
  expect(parseRoute("#ventas/con-adeudo")).toEqual({ page: "sales", filter: "owed" });
  expect(parseRoute("#ventas/vencidas")).toEqual({ page: "sales", filter: "overdue" });
  expect(parseRoute("#ventas/por-entregar")).toEqual({ page: "sales", filter: "pending" });
  expect(parseRoute("#ventas/otra")).toBeUndefined();
  expect(parseRoute("#inventario/bajos")).toEqual({ page: "inventory", filter: "low" });
  expect(parseRoute("#inventario/desactivados")).toEqual({ page: "inventory", filter: "off" });
  expect(parseRoute("#configuracion")).toEqual({ page: "settings" });
  expect(parseRoute("#respaldo")).toEqual({ page: "backup" });
  expect(parseRoute("#paciente-nuevo")).toEqual({ page: "new" });
  expect(parseRoute(`#paciente/${id}`)).toEqual({ page: "record", id });
  expect(parseRoute(`#paciente/${id}/editar`)).toEqual({ page: "edit", id });
  expect(parseRoute(`#paciente/${id}/examen-nuevo`)).toEqual({ page: "exam", id });
  expect(parseRoute(`#paciente/${id}/examen/${examId}`)).toEqual({ page: "exam", id, examId });
  expect(parseRoute("#inventario")).toEqual({ page: "inventory" });
  expect(parseRoute("#inventario/importar")).toEqual({ page: "import" });
  expect(parseRoute("#inventario/otra")).toBeUndefined();
  expect(parseRoute("#producto-nuevo")).toEqual({ page: "product-new" });
  expect(parseRoute(`#producto/${id}`)).toEqual({ page: "product", id });
  expect(parseRoute(`#producto/${id}/editar`)).toEqual({ page: "product-edit", id });
  expect(parseRoute(`#producto/${id}/movimiento`)).toEqual({ page: "movement", id });
  expect(parseRoute("#producto/abc")).toBeUndefined();
  expect(parseRoute(`#producto/${id}/borrar`)).toBeUndefined();
  expect(parseRoute("#ventas")).toEqual({ page: "sales" });
  expect(parseRoute("#venta-nueva")).toEqual({ page: "sale-new" });
  expect(parseRoute(`#venta-nueva/${id}`)).toEqual({ page: "sale-new", id });
  expect(parseRoute(`#venta/${id}`)).toEqual({ page: "sale", id });
  for (const [address, page] of [["avance", "sale-progress"], ["pago", "sale-payment"], ["reembolso", "sale-refund"], ["devolucion", "sale-return"], ["cancelar", "sale-cancel"], ["garantia", "warranty"]])
    expect(parseRoute(`#venta/${id}/${address}`)).toEqual({ page, id });
  expect(parseRoute("#venta")).toBeUndefined();
  expect(parseRoute("#venta/abc")).toBeUndefined();
  expect(parseRoute(`#venta/${id}/borrar`)).toBeUndefined();
  expect(parseRoute("#venta-nueva/Persona")).toBeUndefined();
  expect(parseRoute("#paciente/abc")).toBeUndefined();
});

test("the money addresses, and which section each one belongs to", () => {
  expect(parseRoute("#dinero")).toEqual({ page: "expenses" });
  expect(parseRoute("#dinero/gasto-nuevo")).toEqual({ page: "expense-new" });
  expect(parseRoute(`#dinero/gasto/${id}`)).toEqual({ page: "expense", id });
  expect(parseRoute(`#dinero/gasto/${id}/editar`)).toEqual({ page: "expense-edit", id });
  expect(parseRoute("#dinero/fijos")).toEqual({ page: "fixed-list" });
  expect(parseRoute("#dinero/fijo-nuevo")).toEqual({ page: "fixed-new" });
  expect(parseRoute(`#dinero/fijo/${id}`)).toEqual({ page: "fixed", id });
  for (const [address, page] of [["editar", "fixed-edit"], ["monto", "fixed-amount"], ["pago", "fixed-pay"]])
    expect(parseRoute(`#dinero/fijo/${id}/${address}`)).toEqual({ page, id });
  expect(parseRoute("#dinero/otra")).toBeUndefined();
  expect(parseRoute("#dinero/caja")).toEqual({ page: "cash" });
  expect(parseRoute("#dinero/caja/movimiento")).toEqual({ page: "cash-movement" });
  expect(parseRoute("#dinero/caja/conteo")).toEqual({ page: "cash-count" });
  expect(parseRoute("#dinero/cierres")).toEqual({ page: "closings" });
  expect(parseRoute("#dinero/cierres/semana/2026-12-21")).toEqual({ page: "closing-week", id: "2026-12-21" });
  expect(parseRoute("#dinero/cierres/mes/2026-12")).toEqual({ page: "closing-month", id: "2026-12" });
  for (const bad of [
    "#dinero/caja/otra", "#dinero/cierres/", "#dinero/cierres/semana", "#dinero/cierres/semana/2026-02-30", "#dinero/cierres/semana/2026-12",
    "#dinero/cierres/mes/2026-13", "#dinero/cierres/mes/2026-00", "#dinero/cierres/mes/2026-12-01", "#dinero/cierres/semana/0001-01-01", "#dinero/cierres/dia/2026-12-21",
    "#dinero/toString", "toString",
  ]) expect(parseRoute(bad), bad).toBeUndefined();
  for (const address of ["#dinero/caja/conteo", "#dinero/cierres/mes/2026-12"]) {
    const route = parseRoute(address)!;
    expect([isMoneyRoute(route), isClosingsRoute(route)], address).toEqual([true, true]);
  }
  expect(isClosingsRoute(parseRoute("#dinero/fijos")!)).toBe(false);
  expect(parseRoute("#dinero/gasto/abc")).toBeUndefined();
  expect(parseRoute(`#dinero/gasto/${id}/borrar`)).toBeUndefined();

  const sections = (hash: string) => {
    const route = parseRoute(hash)!;
    return [isSalesRoute(route), isInventoryRoute(route), isMoneyRoute(route)];
  };
  expect(sections("#venta-nueva")).toEqual([true, false, false]);
  expect(sections(`#producto/${id}/movimiento`)).toEqual([false, true, false]);
  expect(sections("#inventario/importar")).toEqual([false, true, false]);
  expect(sections(`#dinero/fijo/${id}/pago`)).toEqual([false, false, true]);
  expect(sections(`#paciente/${id}/examen-nuevo`)).toEqual([false, false, false]);
});

test("the agenda addresses: a day, a week, a new appointment with a day or a patient, and one", () => {
  expect(parseRoute("#agenda")).toEqual({ page: "agenda-day" });
  expect(parseRoute("#agenda/dia/2026-12-23")).toEqual({ page: "agenda-day", id: "2026-12-23" });
  expect(parseRoute("#agenda/semana/2026-12-23")).toEqual({ page: "agenda-week", id: "2026-12-23" });
  expect(parseRoute("#cita-nueva")).toEqual({ page: "appointment-new" });
  expect(parseRoute("#cita-nueva/2026-12-23")).toEqual({ page: "appointment-new", date: "2026-12-23" });
  expect(parseRoute(`#cita-nueva/${id}`)).toEqual({ page: "appointment-new", id });
  expect(parseRoute(`#cita-nueva/2026-12-23/${id}`)).toEqual({ page: "appointment-new", id, date: "2026-12-23" });
  expect(parseRoute(`#cita/${id}`)).toEqual({ page: "appointment", id });
  expect(parseRoute(`#cita/${id}/editar`)).toEqual({ page: "appointment-edit", id });
  for (const bad of ["#agenda/dia", "#agenda/semana/2026-02-30", "#agenda/dia/0026-12-23", "#agenda/mes/2026-12", "#cita-nueva/2026-02-30", "#cita-nueva/Persona", "#cita", "#cita/abc", `#cita/${id}/borrar`])
    expect(parseRoute(bad), bad).toBeUndefined();
  expect(isAgendaRoute(parseRoute("#cita-nueva")!)).toBe(true);
  expect(isAgendaRoute(parseRoute("#pacientes")!)).toBe(false);
});
