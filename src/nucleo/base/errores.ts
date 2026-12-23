export type CodigoError = "otra-pestana" | "sin-almacenamiento" | "version-nueva" | "migracion" | "archivo-invalido" | "fallo";

export class ErrorBase extends Error {
  readonly codigo: CodigoError;
  constructor(codigo: CodigoError, mensaje: string) {
    super(mensaje);
    this.name = "ErrorBase";
    this.codigo = codigo;
  }
}
