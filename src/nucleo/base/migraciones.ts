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
];
