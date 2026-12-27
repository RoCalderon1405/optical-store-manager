/** What was about to be written had changed in storage since it was opened; nothing was saved. */
export class StaleError<Stored = undefined> extends Error {
  readonly code = "stale";
  /** Not in the message: errors must not carry the data of anyone. */
  readonly stored: Stored;
  readonly fields: (keyof Stored)[];
  constructor(message: string, stored?: Stored, fields: (keyof Stored)[] = []) {
    super(message);
    this.name = "StaleError";
    this.stored = stored as Stored;
    this.fields = fields;
  }
}
