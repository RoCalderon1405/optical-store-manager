import { expect, test } from "vitest";
import { parseRoute } from "../src/app/routes";

const id = "0f8b7c1e-2a3d-4e5f-9a6b-1c2d3e4f5a6b";
const examId = "7a1b2c3d-4e5f-4a6b-8c9d-0e1f2a3b4c5d";

test("each address shows its page, and an unknown one shows none", () => {
  expect(parseRoute("")).toEqual({ page: "home" });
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
