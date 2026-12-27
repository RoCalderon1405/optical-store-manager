import { z } from "zod";

// The CSP forbids eval. zod decides when each schema is built, so this must be imported before any schema.
z.config({ jitless: true });
