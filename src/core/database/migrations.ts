/** Identifies the file as a database of this manager ("GEST"). */
export const APPLICATION_ID = 0x47455354;

// Shared by the versions that add triggers: changing what they produce would edit a published migration.
const local = "(SELECT merging FROM local) = 0";
const advance = `INSERT INTO version SELECT device, 1 FROM local WHERE true
       ON CONFLICT (device) DO UPDATE SET number = number + 1;`;
// Upsert and not OR REPLACE: the OR of the statement that fires the trigger would override it.
const mark = (key: string) => `INSERT INTO mark SELECT ${key}, v.device, v.number FROM version v JOIN local l ON l.device = v.device WHERE true
       ON CONFLICT (key) DO UPDATE SET device = excluded.device, number = excluded.number;`;
const trigger = (name: string, when: string, body: string, condition = "") =>
  `CREATE TRIGGER ${name} AFTER ${when} WHEN ${local}${condition} BEGIN ${body} END;`;
const field = (f: string) => mark(`'patient/' || NEW.id || '/${f}'`);
const setting = advance + mark("'setting/' || NEW.key");

/**
 * The position is the version: MIGRATIONS[0] takes the database to 1.
 * A published migration is not edited; another one is added at the end.
 */
export const MIGRATIONS: readonly string[] = [
  `PRAGMA application_id = ${APPLICATION_ID};
   CREATE TABLE patient (
     id TEXT PRIMARY KEY NOT NULL,
     name TEXT NOT NULL CHECK (trim(name) <> ''),
     phone TEXT NOT NULL
   ) STRICT;
   CREATE TABLE payment (
     id TEXT PRIMARY KEY NOT NULL,
     patient_id TEXT NOT NULL REFERENCES patient (id),
     cents INTEGER NOT NULL CHECK (cents <> 0),
     date TEXT NOT NULL CHECK (date GLOB '????-??-??')
   ) STRICT;
   CREATE TRIGGER payment_no_update BEFORE UPDATE ON payment
     BEGIN SELECT RAISE(ABORT, 'Los pagos no se editan'); END;
   CREATE TRIGGER payment_no_delete BEFORE DELETE ON payment
     BEGIN SELECT RAISE(ABORT, 'Los pagos no se borran'); END;`,
  history(),
  // Version 3: who opens the app on this device. One row, not merged between devices. The password
  // envelope is not here: it lives in `setting`, which is merged.
  `CREATE TABLE access (
     id INTEGER PRIMARY KEY CHECK (id = 1),
     email TEXT NOT NULL,
     store TEXT NOT NULL,
     code_envelope TEXT NOT NULL
   ) STRICT;`,
  patientDetails(),
  exams(),
  inventory(),
  sales(),
  money(),
  // Version 9: appointments. The patient goes inside the value, so the use case checks it: there is no reference.
  whole("appointment", "Las citas no se borran"),
  // Version 10: what this device sent to Google Calendar. No triggers: it is not merged and is no change to back up.
  `CREATE TABLE invitation (
     appointment_id TEXT PRIMARY KEY NOT NULL,
     sent TEXT NOT NULL DEFAULT '',
     trying TEXT NOT NULL DEFAULT '',
     different TEXT NOT NULL DEFAULT ''
   ) STRICT;`,
  // Version 11: what was decided about a return that looked repeated. Its id is the return's; the use case checks it.
  whole("return_review", "Las revisiones de devoluciones no se borran"),
];

/**
 * Version 2: history for merging between devices. The triggers number every local write,
 * so no path can forget it; they are only turned off while merging (local.merging).
 * What came from version 1 carries no mark and counts as ('', 0): the same on every device.
 */
function history() {
  return `
   CREATE TABLE local (
     id INTEGER PRIMARY KEY CHECK (id = 1),
     device TEXT NOT NULL,
     merging INTEGER NOT NULL DEFAULT 0,
     uploaded INTEGER NOT NULL DEFAULT 0
   ) STRICT;
   INSERT INTO local (id, device) VALUES (1, lower(hex(randomblob(16))));
   CREATE TABLE version (device TEXT PRIMARY KEY NOT NULL, number INTEGER NOT NULL) STRICT;
   CREATE TABLE mark (key TEXT PRIMARY KEY NOT NULL, device TEXT NOT NULL, number INTEGER NOT NULL) STRICT;
   CREATE TABLE setting (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL) STRICT;
   -- What was already there counts as one write of this device: it still needs backing up.
   INSERT INTO version SELECT device, 1 FROM local WHERE EXISTS (SELECT 1 FROM patient);
   ${trigger("patient_new", "INSERT ON patient", advance + field("name") + field("phone"))}
   ${trigger("patient_name", "UPDATE OF name ON patient", advance + field("name"), " AND NEW.name IS NOT OLD.name")}
   ${trigger("patient_phone", "UPDATE OF phone ON patient", advance + field("phone"), " AND NEW.phone IS NOT OLD.phone")}
   ${trigger("payment_new", "INSERT ON payment", advance)}
   ${trigger("setting_new", "INSERT ON setting", setting)}
   ${trigger("setting_change", "UPDATE OF value ON setting", setting, " AND NEW.value IS NOT OLD.value")}
   CREATE TRIGGER patient_same_id BEFORE UPDATE OF id ON patient WHEN NEW.id IS NOT OLD.id
     BEGIN SELECT RAISE(ABORT, 'El identificador no se cambia'); END;
   -- Deleting patients does not exist yet: they would reappear when merging. With payments the reference already prevents it.
   CREATE TRIGGER patient_no_delete BEFORE DELETE ON patient WHEN NOT EXISTS (SELECT 1 FROM payment WHERE patient_id = OLD.id)
     BEGIN SELECT RAISE(ABORT, 'Los pacientes no se borran'); END;`;
}

/**
 * Version 4: the rest of the patient. '' means absent. No write and no mark for the patients that
 * already exist: it counts as ('', 0) on every device, so migrating two of them invents no conflict.
 */
function patientDetails() {
  const added = ["email", "birth_date", "guardian_name", "guardian_phone"];
  const shape = "[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]";
  return `
   ALTER TABLE patient ADD COLUMN email TEXT NOT NULL DEFAULT '';
   ALTER TABLE patient ADD COLUMN birth_date TEXT NOT NULL DEFAULT '' CHECK (birth_date = '' OR birth_date GLOB '${shape}');
   ALTER TABLE patient ADD COLUMN guardian_name TEXT NOT NULL DEFAULT '';
   ALTER TABLE patient ADD COLUMN guardian_phone TEXT NOT NULL DEFAULT '';
   -- A new patient marks every field and is still one write.
   DROP TRIGGER patient_new;
   ${trigger("patient_new", "INSERT ON patient", advance + ["name", "phone", ...added].map(field).join(""))}
   ${added.map((f) => trigger(`patient_${f}`, `UPDATE OF ${f} ON patient`, advance + field(f), ` AND NEW.${f} IS NOT OLD.${f}`)).join("\n   ")}`;
}

/**
 * Version 5: eye exams. Each one is a single mergeable value, `data`: field by field could mix the
 * sphere of one device with the axis of another, a prescription nobody measured.
 */
function exams() {
  const write = advance + mark("'exam/' || NEW.patient_id || '/' || NEW.id");
  return `
   CREATE TABLE exam (
     id TEXT PRIMARY KEY NOT NULL,
     patient_id TEXT NOT NULL REFERENCES patient (id),
     data TEXT NOT NULL CHECK (json_valid(data))
   ) STRICT;
   CREATE INDEX exam_patient ON exam (patient_id);
   ${trigger("exam_new", "INSERT ON exam", write)}
   ${trigger("exam_data", "UPDATE OF data ON exam", write, " AND NEW.data IS NOT OLD.data")}
   CREATE TRIGGER exam_same_id BEFORE UPDATE OF id, patient_id ON exam WHEN NEW.id IS NOT OLD.id OR NEW.patient_id IS NOT OLD.patient_id
     BEGIN SELECT RAISE(ABORT, 'El examen no cambia de identificador ni de paciente'); END;
   -- They would reappear when merging.
   CREATE TRIGGER exam_no_delete BEFORE DELETE ON exam
     BEGIN SELECT RAISE(ABORT, 'Los exámenes no se borran'); END;`;
}

/**
 * Version 6: inventory. A product is a single mergeable value, like an exam. A movement is only added:
 * the stock is the sum of its quantities and is not stored.
 */
function inventory() {
  const write = advance + mark("'product/' || NEW.id");
  return `
   CREATE TABLE product (
     id TEXT PRIMARY KEY NOT NULL,
     data TEXT NOT NULL CHECK (json_valid(data))
   ) STRICT;
   CREATE TABLE stock_movement (
     id TEXT PRIMARY KEY NOT NULL,
     product_id TEXT NOT NULL REFERENCES product (id),
     quantity INTEGER NOT NULL CHECK (quantity <> 0),
     kind TEXT NOT NULL CHECK (kind IN ('Inicial', 'Entrada', 'Salida', 'Ajuste')),
     date TEXT NOT NULL CHECK (date GLOB '????-??-??'),
     unit_cost INTEGER CHECK (unit_cost >= 0),
     reason TEXT NOT NULL,
     CHECK (CASE kind WHEN 'Salida' THEN quantity < 0 WHEN 'Ajuste' THEN 1 ELSE quantity > 0 END)
   ) STRICT;
   CREATE INDEX stock_movement_product ON stock_movement (product_id);
   ${trigger("product_new", "INSERT ON product", write)}
   ${trigger("product_data", "UPDATE OF data ON product", write, " AND NEW.data IS NOT OLD.data")}
   CREATE TRIGGER product_same_id BEFORE UPDATE OF id ON product WHEN NEW.id IS NOT OLD.id
     BEGIN SELECT RAISE(ABORT, 'El identificador no se cambia'); END;
   -- They would reappear when merging.
   CREATE TRIGGER product_no_delete BEFORE DELETE ON product
     BEGIN SELECT RAISE(ABORT, 'Los productos no se borran'); END;
   ${trigger("stock_movement_new", "INSERT ON stock_movement", advance)}
   CREATE TRIGGER stock_movement_no_update BEFORE UPDATE ON stock_movement
     BEGIN SELECT RAISE(ABORT, 'Los movimientos no se editan'); END;
   CREATE TRIGGER stock_movement_no_delete BEFORE DELETE ON stock_movement
     BEGIN SELECT RAISE(ABORT, 'Los movimientos no se borran'); END;`;
}

/**
 * Version 7: sales. What was agreed (`sale`) and what was returned are only added; what changes about a sale is
 * one mergeable value, `sale_progress`. `payment` is rebuilt, since SQLite cannot make a column optional: every
 * row keeps its rowid, and it is copied before the triggers exist, so nothing counts as a write.
 * The methods are not listed in a CHECK: adding one would need another rebuild. A fee can only be negative in a refund.
 */
function sales() {
  const write = advance + mark("'sale_progress/' || NEW.id");
  const appendOnly = (table: string, plural: string) => `${trigger(`${table}_new`, `INSERT ON ${table}`, advance)}
   CREATE TRIGGER ${table}_no_update BEFORE UPDATE ON ${table}
     BEGIN SELECT RAISE(ABORT, '${plural} no se editan'); END;
   CREATE TRIGGER ${table}_no_delete BEFORE DELETE ON ${table}
     BEGIN SELECT RAISE(ABORT, '${plural} no se borran'); END;`;
  return `
   CREATE TABLE sale (
     id TEXT PRIMARY KEY NOT NULL,
     patient_id TEXT REFERENCES patient (id),
     date TEXT NOT NULL CHECK (date GLOB '????-??-??'),
     data TEXT NOT NULL CHECK (json_valid(data))
   ) STRICT;
   CREATE INDEX sale_patient ON sale (patient_id);
   ${appendOnly("sale", "Las ventas")}
   CREATE TABLE sale_progress (
     id TEXT PRIMARY KEY NOT NULL REFERENCES sale (id),
     data TEXT NOT NULL CHECK (json_valid(data))
   ) STRICT;
   ${trigger("sale_progress_new", "INSERT ON sale_progress", write)}
   ${trigger("sale_progress_data", "UPDATE OF data ON sale_progress", write, " AND NEW.data IS NOT OLD.data")}
   CREATE TRIGGER sale_progress_same_id BEFORE UPDATE OF id ON sale_progress WHEN NEW.id IS NOT OLD.id
     BEGIN SELECT RAISE(ABORT, 'El identificador no se cambia'); END;
   -- They would reappear when merging.
   CREATE TRIGGER sale_progress_no_delete BEFORE DELETE ON sale_progress
     BEGIN SELECT RAISE(ABORT, 'El avance de una venta no se borra'); END;
   CREATE TABLE sale_return (
     id TEXT PRIMARY KEY NOT NULL,
     sale_id TEXT NOT NULL REFERENCES sale (id),
     date TEXT NOT NULL CHECK (date GLOB '????-??-??'),
     credited INTEGER NOT NULL CHECK (credited >= 0),
     products TEXT NOT NULL CHECK (json_valid(products)),
     reason TEXT NOT NULL
   ) STRICT;
   CREATE INDEX sale_return_sale ON sale_return (sale_id);
   ${appendOnly("sale_return", "Las devoluciones")}

   -- It names payment, which would stop the rename; it is created again as it was.
   DROP TRIGGER patient_no_delete;
   CREATE TABLE payment_v7 (
     id TEXT PRIMARY KEY NOT NULL,
     patient_id TEXT REFERENCES patient (id),
     cents INTEGER NOT NULL CHECK (cents <> 0),
     date TEXT NOT NULL CHECK (date GLOB '????-??-??'),
     sale_id TEXT REFERENCES sale (id),
     method TEXT NOT NULL DEFAULT '',
     fee INTEGER NOT NULL DEFAULT 0 CHECK (fee >= 0 OR cents < 0),
     CHECK (patient_id IS NOT NULL OR sale_id IS NOT NULL)
   ) STRICT;
   INSERT INTO payment_v7 (rowid, id, patient_id, cents, date) SELECT rowid, id, patient_id, cents, date FROM payment;
   DROP TABLE payment;
   ALTER TABLE payment_v7 RENAME TO payment;
   CREATE INDEX payment_sale ON payment (sale_id);
   ${appendOnly("payment", "Los pagos")}
   CREATE TRIGGER patient_no_delete BEFORE DELETE ON patient WHEN NOT EXISTS (SELECT 1 FROM payment WHERE patient_id = OLD.id)
     BEGIN SELECT RAISE(ABORT, 'Los pacientes no se borran'); END;`;
}

/** A "whole" table: `(id, data)`, merged by its whole value, never deleted. */
function whole(table: string, refusal: string) {
  const write = advance + mark(`'${table}/' || NEW.id`);
  return `
   CREATE TABLE ${table} (
     id TEXT PRIMARY KEY NOT NULL,
     data TEXT NOT NULL CHECK (json_valid(data))
   ) STRICT;
   ${trigger(`${table}_new`, `INSERT ON ${table}`, write)}
   ${trigger(`${table}_data`, `UPDATE OF data ON ${table}`, write, " AND NEW.data IS NOT OLD.data")}
   CREATE TRIGGER ${table}_same_id BEFORE UPDATE OF id ON ${table} WHEN NEW.id IS NOT OLD.id
     BEGIN SELECT RAISE(ABORT, 'El identificador no se cambia'); END;
   -- They would reappear when merging.
   CREATE TRIGGER ${table}_no_delete BEFORE DELETE ON ${table}
     BEGIN SELECT RAISE(ABORT, '${refusal}'); END;`;
}

/**
 * Version 8: money. An expense and a fixed expense are each one mergeable value. What is put in or taken out of
 * the drawer and each count of it are only added. Which fixed expense a payment is of goes inside its value, so
 * the use case checks it: there is no reference.
 */
function money() {
  const addOnly = (table: string, columns: string, plural: string) => `
   CREATE TABLE ${table} (
     id TEXT PRIMARY KEY NOT NULL,
     date TEXT NOT NULL CHECK (date GLOB '????-??-??'),
     ${columns}
   ) STRICT;
   ${trigger(`${table}_new`, `INSERT ON ${table}`, advance)}
   CREATE TRIGGER ${table}_no_update BEFORE UPDATE ON ${table}
     BEGIN SELECT RAISE(ABORT, '${plural} no se editan'); END;
   CREATE TRIGGER ${table}_no_delete BEFORE DELETE ON ${table}
     BEGIN SELECT RAISE(ABORT, '${plural} no se borran'); END;`;
  return [
    whole("fixed_expense", "Los gastos fijos no se borran"),
    whole("expense", "Los gastos no se borran"),
    addOnly("cash_movement", "cents INTEGER NOT NULL CHECK (cents <> 0),\n     reason TEXT NOT NULL CHECK (trim(reason) <> '')", "Los movimientos de caja"),
    addOnly("cash_count", "moment TEXT NOT NULL,\n     counted INTEGER NOT NULL CHECK (counted >= 0),\n     expected INTEGER NOT NULL,\n     note TEXT NOT NULL", "Los cortes de caja"),
  ].join("");
}
