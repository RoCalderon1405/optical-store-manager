/** How to move between addresses; the app owns the history. */
export type Nav = {
  go: (hash: string) => void;
  replace: (hash: string) => void;
  leave: (fallback: string) => void;
  /** To the list of the section. */
  home: () => void;
  saved: (record: string) => void;
  guard: (action: () => void) => void;
};
