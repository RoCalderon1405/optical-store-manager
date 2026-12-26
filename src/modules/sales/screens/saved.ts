/** What a form of one sale tells the list when it has saved. */
export type Saved = (saleId: string, stillOpen: () => boolean) => Promise<void>;
