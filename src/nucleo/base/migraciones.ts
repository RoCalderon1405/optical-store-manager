/** Identifica el archivo como una base de este gestor ("GEST"). */
export const ID_APLICACION = 0x47455354;

/**
 * La posición es la versión: MIGRACIONES[0] lleva la base a la 1.
 * Una migración publicada no se edita; se agrega otra al final.
 */
export const MIGRACIONES: readonly string[] = [
  `PRAGMA application_id = ${ID_APLICACION};
   CREATE TABLE paciente (
     id TEXT PRIMARY KEY NOT NULL,
     nombre TEXT NOT NULL CHECK (trim(nombre) <> ''),
     telefono TEXT NOT NULL
   ) STRICT;
   CREATE TABLE pago (
     id TEXT PRIMARY KEY NOT NULL,
     paciente_id TEXT NOT NULL REFERENCES paciente (id),
     centavos INTEGER NOT NULL CHECK (centavos <> 0),
     fecha TEXT NOT NULL CHECK (fecha GLOB '????-??-??')
   ) STRICT;
   CREATE TRIGGER pago_sin_cambios BEFORE UPDATE ON pago
     BEGIN SELECT RAISE(ABORT, 'Los pagos no se editan'); END;
   CREATE TRIGGER pago_sin_borrado BEFORE DELETE ON pago
     BEGIN SELECT RAISE(ABORT, 'Los pagos no se borran'); END;`,
  historial(),
];

/**
 * Versión 2: historial para combinar entre dispositivos. Los triggers numeran cada escritura local,
 * así ningún camino puede olvidarlo; solo se apagan mientras se combina (local.combinando).
 * Lo que venía de la versión 1 no lleva marca y vale como ('', 0): igual en todos los dispositivos.
 */
function historial() {
  const local = "(SELECT combinando FROM local) = 0";
  const avanzar = `INSERT INTO version SELECT dispositivo, 1 FROM local WHERE true
       ON CONFLICT (dispositivo) DO UPDATE SET numero = numero + 1;`;
  // Upsert y no OR REPLACE: el OR de la sentencia que dispara el trigger lo anularía.
  const marcar = (clave: string) => `INSERT INTO marca SELECT ${clave}, v.dispositivo, v.numero FROM version v JOIN local l ON l.dispositivo = v.dispositivo WHERE true
       ON CONFLICT (clave) DO UPDATE SET dispositivo = excluded.dispositivo, numero = excluded.numero;`;
  const trigger = (nombre: string, cuando: string, cuerpo: string, si = "") =>
    `CREATE TRIGGER ${nombre} AFTER ${cuando} WHEN ${local}${si} BEGIN ${cuerpo} END;`;
  const campo = (c: string) => marcar(`'paciente/' || NEW.id || '/${c}'`);
  const ajuste = avanzar + marcar("'ajuste/' || NEW.clave");

  return `
   CREATE TABLE local (
     id INTEGER PRIMARY KEY CHECK (id = 1),
     dispositivo TEXT NOT NULL,
     combinando INTEGER NOT NULL DEFAULT 0,
     subida INTEGER NOT NULL DEFAULT 0
   ) STRICT;
   INSERT INTO local (id, dispositivo) VALUES (1, lower(hex(randomblob(16))));
   CREATE TABLE version (dispositivo TEXT PRIMARY KEY NOT NULL, numero INTEGER NOT NULL) STRICT;
   CREATE TABLE marca (clave TEXT PRIMARY KEY NOT NULL, dispositivo TEXT NOT NULL, numero INTEGER NOT NULL) STRICT;
   CREATE TABLE ajuste (clave TEXT PRIMARY KEY NOT NULL, valor TEXT NOT NULL) STRICT;
   -- Lo que ya había cuenta como una escritura de este dispositivo: falta respaldarlo.
   INSERT INTO version SELECT dispositivo, 1 FROM local WHERE EXISTS (SELECT 1 FROM paciente);
   ${trigger("paciente_nuevo", "INSERT ON paciente", avanzar + campo("nombre") + campo("telefono"))}
   ${trigger("paciente_nombre", "UPDATE OF nombre ON paciente", avanzar + campo("nombre"), " AND NEW.nombre IS NOT OLD.nombre")}
   ${trigger("paciente_telefono", "UPDATE OF telefono ON paciente", avanzar + campo("telefono"), " AND NEW.telefono IS NOT OLD.telefono")}
   ${trigger("pago_nuevo", "INSERT ON pago", avanzar)}
   ${trigger("ajuste_nuevo", "INSERT ON ajuste", ajuste)}
   ${trigger("ajuste_cambio", "UPDATE OF valor ON ajuste", ajuste, " AND NEW.valor IS NOT OLD.valor")}
   CREATE TRIGGER paciente_mismo_id BEFORE UPDATE OF id ON paciente WHEN NEW.id IS NOT OLD.id
     BEGIN SELECT RAISE(ABORT, 'El identificador no se cambia'); END;
   -- Borrar pacientes aún no existe: al combinar reaparecerían. Con pagos ya lo impide la referencia.
   CREATE TRIGGER paciente_sin_borrado BEFORE DELETE ON paciente WHEN NOT EXISTS (SELECT 1 FROM pago WHERE paciente_id = OLD.id)
     BEGIN SELECT RAISE(ABORT, 'Los pacientes no se borran'); END;`;
}
