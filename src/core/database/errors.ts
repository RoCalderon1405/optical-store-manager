export type ErrorCode = "other-tab" | "no-storage" | "newer-version" | "migration" | "invalid-file" | "failure";

export class DatabaseError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = "DatabaseError";
    this.code = code;
  }
}
