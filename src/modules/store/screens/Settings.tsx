import { Form } from "@base-ui/react/form";
import { type ChangeEvent, type CSSProperties, useEffect, useState } from "react";
import { Button } from "../../../common/Button";
import { Field } from "../../../common/Field";
import { InstallSection } from "../../../common/install";
import { Select } from "../../../common/Select";
import { StaleNotice } from "../../../common/StaleNotice";
import { storeColors } from "../../../common/storeColors";
import { type Theme, THEMES } from "../../../common/theme";
import { notify } from "../../../common/Toast";
import type { Database } from "../../../core/database/connection";
import { isReadable, makeReadable, type Palette, READY_PALETTES } from "../../../shared/palette";
import { StaleError } from "../../../shared/stale";
import { showPhone } from "../../../shared/validation";
import { type Brand, changesOf, draftOf, MAX_ADDRESS, MAX_NAME, type Store, storeChanges, TIME_ZONES } from "../domain";
import { saveStore } from "../use-cases";
import { BrandMark } from "./BrandMark";
import { BrandValue } from "./BrandValue";
import { readLogo } from "./image";
import "./settings.css";

const ZONES = [{ value: "", label: "La de este dispositivo" }, ...TIME_ZONES];
const COLORS = [["primary", "Color principal"], ["accent", "Color de acento"]] as const;

/** How the store looks in one theme, whatever theme is in use now. */
function Preview({ theme, store }: { theme: "light" | "dark"; store: Store }) {
  const colors = storeColors(store.brand!);
  const dark = theme === "dark";
  const style = {
    "--solido": dark ? colors["--primario-solido"] : colors["--primario-claro"],
    "--acento": dark ? colors["--acento-oscuro"] : colors["--acento-claro"],
  } as CSSProperties;
  return (
    <figure className="preview" data-preview={theme} style={style}>
      <div className="preview-bar"><BrandMark store={store} /></div>
      <div className="preview-page">
        <BrandMark store={store} />
        <span className="preview-button">Guardar</span>
        <span className="preview-link">Enlace</span>
      </div>
      <figcaption>{dark ? "Oscuro" : "Claro"}</figcaption>
    </figure>
  );
}

export function Settings({ database, store, onSaved, onDirty, onBackup }: {
  database: Database;
  store: Store;
  onSaved: (store: Store) => void;
  onDirty: (dirty: boolean) => void;
  onBackup: () => void;
}) {
  const [draft, setDraft] = useState(() => draftOf(store));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [logoNote, setLogoNote] = useState<{ text: string; error?: boolean }>();
  const [colorNote, setColorNote] = useState("");
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  /** What a save was refused for. */
  const [stale, setStale] = useState<StaleError<Store>>();
  const [theme, setTheme] = useState(() => window.theme.get());

  /** The store the form was filled with: only what differs from it is a change of the person. */
  const [base, setBase] = useState(store);
  const changes = changesOf(base, draft);
  // A store without a name always has a pending name; an empty one is not something to lose.
  const dirty = !!changes.brand || changes.phone !== undefined || changes.timeZone !== undefined || changes.address !== undefined || draft.name.trim() !== draftOf(base).name;
  // A merge can change the store with this open: an untouched form takes the new data.
  if (base !== store && !dirty) {
    setBase(store);
    setDraft(draftOf(store));
  }
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  const setBrand = (change: Partial<Brand>) => { setDraft((d) => ({ ...d, brand: { ...d.brand, ...change } })); setFailed(""); };
  const setPalette = ({ primary, accent }: Palette) => { setBrand({ primary, accent }); setColorNote(""); };

  async function pickLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // picking the same file again must count
    if (!file) return;
    try {
      const { logo, palette } = await readLogo(file);
      setBrand({ logo });
      if (palette) setPalette(palette);
      setLogoNote({ text: palette ? "Tomamos los colores de tu logo. Puedes cambiarlos." : "Tu logo no tiene un color propio. Elige una paleta o tus colores." });
    } catch (e) {
      setLogoNote({ text: (e as Error).message, error: true });
    }
  }

  function pickColor(key: "primary" | "accent", value: string) {
    const color = value.toUpperCase();
    setBrand({ [key]: isReadable(color) ? color : makeReadable(color) });
    setColorNote(isReadable(color) ? "" : "Oscurecimos ese color para que se lea bien.");
  }

  function type(key: "name" | "phone" | "timeZone" | "address", value: string) {
    setDraft((d) => ({ ...d, [key]: value }));
    // The other field keeps its error.
    setErrors(({ [key]: _, ...others }) => others);
    setFailed("");
  }

  async function save() {
    setFailed("");
    setStale(undefined);
    const checked = storeChanges.safeParse(changes);
    if (!checked.success) {
      const messageOf = (key: string) => checked.error.issues.find((i) => i.path[0] === key)?.message;
      const name = messageOf("name"), phone = messageOf("phone"), brand = messageOf("brand"), address = messageOf("address");
      setErrors({ ...(name && { name }), ...(phone && { phone }), ...(address && { address }) });
      if (brand) setFailed(brand);
      return;
    }
    setBusy(true);
    try {
      const saved = await saveStore(database, changes, base);
      setBase(saved);
      setDraft(draftOf(saved));
      onSaved(saved);
      notify("Cambios guardados");
    } catch (e) {
      if (e instanceof StaleError) {
        setStale(e);
        // Seen now: saving again writes over it knowingly. What was typed stays.
        setBase((b) => ({ ...b, ...Object.fromEntries(e.fields.map((k) => [k, e.stored[k]])) }));
        onSaved(e.stored);
      } else setFailed("No se pudo guardar y no se cambió nada. Vuelve a intentar.");
    }
    setBusy(false);
  }

  const preview: Store = { name: draft.name.trim() || null, brand: draft.brand, phone: null, timeZone: null, address: null };
  return (
    <Form errors={errors} onFormSubmit={save}>
      <section aria-labelledby="your-store">
        <h2 id="your-store">Tu óptica</h2>
        <Field name="name" label="Nombre" value={draft.name} maxLength={MAX_NAME} autoComplete="organization" autoCapitalize="words"
          onChange={(e) => type("name", e.target.value)} />
        <Field name="phone" label="WhatsApp de la óptica (opcional)" hint="10 dígitos. Aquí te llegan los registros de tus pacientes."
          type="tel" autoComplete="tel" value={draft.phone} onChange={(e) => type("phone", e.target.value)} />
        <Field name="address" label="Dirección de la óptica (opcional)" hint="Va en los mensajes y las invitaciones de las citas. Las invitaciones ya enviadas no cambian."
          autoComplete="street-address" maxLength={MAX_ADDRESS} value={draft.address} onChange={(e) => type("address", e.target.value)} />
        <div className="ui-field">
          <span className="label" aria-hidden="true">Zona horaria</span>
          <Select label="Zona horaria" describedBy="time-zone-hint" value={draft.timeZone} options={ZONES} onValueChange={(v) => type("timeZone", v)} />
          <p id="time-zone-hint" className="ui-hint">Define en qué día cuenta una venta, un pago o un corte. Las invitaciones de las citas la necesitan.</p>
        </div>
      </section>

      <section aria-labelledby="look">
        <h2 id="look">Logo y colores</h2>
        <div className="row">
          <label className="ui-button file">
            {draft.brand.logo ? "Cambiar imagen" : "Elegir imagen"}
            <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={pickLogo} />
          </label>
          {draft.brand.logo && <Button onClick={() => { setBrand({ logo: null }); setLogoNote(undefined); }}>Quitar logo</Button>}
        </div>
        <p className="ui-hint">PNG, JPG, WebP o SVG</p>
        <p role="status" className={logoNote?.error ? "ui-error" : "note"}>{logoNote?.text}</p>

        <div className="row colors">
          {COLORS.map(([key, label]) => (
            <label key={key}>
              <input type="color" value={draft.brand[key].toLowerCase()} onChange={(e) => pickColor(key, e.target.value)} />
              {label}
            </label>
          ))}
        </div>
        <p role="status" className="note">{colorNote}</p>

        <div className="row" role="group" aria-label="Paletas listas">
          {READY_PALETTES.map((p) => (
            <button key={p.name} type="button" className="swatch" aria-pressed={draft.brand.primary === p.primary && draft.brand.accent === p.accent} onClick={() => setPalette(p)}>
              <span style={{ background: `linear-gradient(135deg, ${p.primary} 55%, ${p.accent} 55%)` }} />
              {p.name}
            </button>
          ))}
        </div>

        <div className="previews" role="group" aria-label="Vista previa">
          <Preview theme="light" store={preview} />
          <Preview theme="dark" store={preview} />
        </div>
      </section>

      {failed && <p role="alert" className="ui-error mt-4">{failed}</p>}
      {stale && (
        <StaleNotice message={stale.message}>
          {stale.fields.includes("name") && <p>Nombre: <b>{stale.stored.name ?? "Sin dato"}</b></p>}
          {stale.fields.includes("phone") && <p>WhatsApp: <b>{showPhone(stale.stored.phone ?? "") || "Sin dato"}</b></p>}
          {stale.fields.includes("address") && <p>Dirección: <b>{stale.stored.address ?? "Sin dato"}</b></p>}
          {stale.fields.includes("timeZone") && <p>Zona horaria: <b>{ZONES.find((z) => z.value === (stale.stored.timeZone ?? ""))?.label}</b></p>}
          {stale.fields.includes("brand") && <><p>Logo y colores:</p><BrandValue value={JSON.stringify(stale.stored.brand)} /></>}
        </StaleNotice>
      )}
      <Button type="submit" variant="solid" disabled={busy} className="mt-6 w-full">{busy ? "Guardando…" : "Guardar"}</Button>

      <section aria-labelledby="backup">
        <h2 id="backup">Respaldo</h2>
        <p className="ui-hint">Guarda tus datos en un archivo cifrado o une los de otro dispositivo.</p>
        <div className="row"><Button onClick={onBackup}>Ir a Respaldo</Button></div>
      </section>

      <section aria-labelledby="appearance">
        <h2 id="appearance">Apariencia</h2>
        <p className="ui-hint">Se aplica al momento y solo en este dispositivo.</p>
        <Select label="Tema" value={theme} options={THEMES} onValueChange={(v) => { window.theme.set(v as Theme); setTheme(v as Theme); }} />
      </section>

      <InstallSection />
    </Form>
  );
}
