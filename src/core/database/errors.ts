export type ErrorCode = "other-tab" | "no-storage" | "newer-version" | "migration" | "invalid-file" | "failure"
  /** Not one of ours: its message is technical and is not for the person. */
  | "unexpected";

export class DatabaseError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = "DatabaseError";
    this.code = code;
  }
}

/** Drizzle puts the parameters, here what the person typed, in its error message: it must not get out. */
export async function quietWrite(write: PromiseLike<unknown>, message: string) {
  try {
    await write;
  } catch (e) {
    throw new Error(message, { cause: (e as Error).cause });
  }
}
