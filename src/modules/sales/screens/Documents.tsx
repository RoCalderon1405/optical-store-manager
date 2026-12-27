/** The PDFs of a sale: the note for the customer and the order for the laboratory. Made here, nothing is saved. */
import { useEffect, useRef, useState } from "react";
import { Button } from "../../../common/Button";
import { longDate } from "../../../common/dates";
import { saveFile } from "../../../common/download";
import { Select } from "../../../common/Select";
import { notify } from "../../../common/Toast";
import type { Database } from "../../../core/database/connection";
import { currentExam, distanceText, type Exam, type Eye, measureText } from "../../exams/domain";
import { listExams } from "../../exams/use-cases";
import type { Store } from "../../store/domain";
import { noteContent, orderContent, type PdfContent } from "../documents";
import { drawPdf, type Jpeg } from "../pdf";
import type { SaleDetail } from "../use-cases";

const PDF = "application/pdf";

/** The logo flattened as JPEG, which a PDF takes as it is. A light logo keeps a dark background. */
async function logoJpeg({ brand }: Store): Promise<Jpeg | null> {
  if (!brand?.logo) return null;
  const image = new Image();
  image.src = `data:image/png;base64,${brand.logo.png}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d")!;
  context.fillStyle = brand.logo.tone === "light" ? brand.primary : "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0);
  const jpeg = Uint8Array.from(atob(canvas.toDataURL("image/jpeg", 0.92).split(",")[1]!), (c) => c.charCodeAt(0));
  return { jpeg, width: canvas.width, height: canvas.height };
}

const canShare = () => !!navigator.canShare?.({ files: [new File([""], "a.pdf", { type: PDF })] });

/** What is on screen of an exam, to tell which one it is before it goes out. */
const summary = (exam: Exam) =>
  ([["OD", exam.right], ["OI", exam.left]] as const)
    .map(([name, eye]) => `${name}: ${(["sphere", "cylinder", "axis", "addition"] satisfies (keyof Eye)[]).map((k) => measureText(eye, k) || "—").join(" / ")}`)
    .join(" · ") + ` · DP: ${distanceText(exam.pupillaryDistance) || "—"}`;

export function Documents({ database, version, detail, store, patientName, originalFolio }: {
  database: Database;
  version: number;
  detail: SaleDetail;
  store: Store;
  patientName?: string;
  originalFolio?: string;
}) {
  const { sale } = detail;
  const { patientId } = sale;
  const ordered = !sale.progress.cancelled;
  /** Undefined while it is read. Without a patient there is nothing to read. */
  const [read, setRead] = useState<{ exams: Exam[]; unreadable: number } | "failed" | undefined>(patientId === null ? { exams: [], unreadable: 0 } : undefined);
  const [attempt, setAttempt] = useState(0);
  /** An exam's id, "none", or '' for not chosen. Undefined until the person chooses. */
  const [picked, setPicked] = useState<string>();
  /** Undefined while it is prepared: sharing must start within the tap, so nothing is awaited then. */
  const [logo, setLogo] = useState<Jpeg | null>();
  const [failure, setFailure] = useState<{ of: "note" | "order"; text: string }>();
  const [share] = useState(canShare);
  const sharing = useRef(false);

  useEffect(() => { logoJpeg(store).then(setLogo, () => setLogo(null)); }, [store]);
  useEffect(() => {
    if (patientId !== null && ordered) listExams(database, patientId).then(setRead, () => setRead("failed"));
  }, [database, patientId, ordered, version, attempt]);

  const found = read === "failed" ? undefined : read;
  const exams = found?.exams.filter((e) => !e.voided) ?? [];
  // An unreadable exam may be the newest one: then none is taken for the current one.
  const preset = found?.unreadable ? "" : (currentExam(exams)?.id ?? "none");
  // A chosen exam that was voided meanwhile is no longer chosen.
  const choice = picked === undefined ? preset : picked === "none" || exams.some((e) => e.id === picked) ? picked : "";
  const chosen = exams.find((e) => e.id === choice);

  function make(of: "note" | "order"): PdfContent {
    if (of === "note") return noteContent(detail, { store, patientName, originalFolio });
    return orderContent(detail, { store, patientName, originalFolio, exam: chosen });
  }

  function hand(of: "note" | "order", how: "share" | "save") {
    setFailure(undefined);
    if (of === "order" && !choice) return setFailure({ of, text: "Elige qué receta va en la orden, o «Sin receta»." });
    const name = `${of === "note" ? "nota" : "orden"}-${sale.folio}.pdf`;
    const failed = () => setFailure({ of, text: how === "share" ? "No se pudo compartir. Usa «Guardar PDF»." : "No se pudo generar el PDF. La venta no cambió." });
    try {
      const data = drawPdf(make(of), logo ?? null);
      if (how === "save") {
        saveFile(data, PDF, name);
        notify("Se inició la descarga del PDF");
      } else if (!sharing.current) {
        sharing.current = true;
        // Only the file: a title or text could carry data of the patient to where it is shared.
        navigator.share({ files: [new File([data], name, { type: PDF })] })
          .catch((e: unknown) => { if ((e as Error)?.name !== "AbortError") failed(); })
          .finally(() => { sharing.current = false; });
      }
    } catch {
      failed();
    }
  }

  const actions = (of: "note" | "order", label: string) => (
    <>
      <div className="document-actions" role="group" aria-label={label}>
        {share && <Button disabled={logo === undefined} onClick={() => hand(of, "share")}>Compartir</Button>}
        <Button disabled={logo === undefined} onClick={() => hand(of, "save")}>Guardar PDF</Button>
      </div>
      {failure?.of === of && <p role="alert" className="ui-error">{failure.text}</p>}
    </>
  );

  return (
    <section className="documents" aria-labelledby="sale-documents">
      <h2 id="sale-documents">Documentos</h2>
      <h3>Nota de venta</h3>
      {actions("note", "Nota de venta")}
      {ordered && (
        <>
          <h3>Orden de laboratorio</h3>
          {read === "failed" ? (
            <>
              <p role="alert">No se pudieron leer los exámenes.</p>
              <Button onClick={() => { setRead(undefined); setAttempt((n) => n + 1); }}>Reintentar</Button>
            </>
          ) : !found ? <p role="status">Cargando…</p> : (
            <>
              {found.unreadable > 0 && (
                <p role="alert" className="ui-warning">No se pudo leer algún examen de este paciente: puede faltar uno más nuevo. Revisa antes de elegir.</p>
              )}
              {exams.length ? (
                <>
                  <Select label="Receta para la orden" value={choice} onValueChange={(v) => { setPicked(v); setFailure(undefined); }} options={[
                    ...(choice ? [] : [{ value: "", label: "Elige la receta" }]),
                    ...exams.map((e) => ({ value: e.id, label: `Examen del ${longDate(e.date)}` })),
                    { value: "none", label: "Sin receta" },
                  ]} />
                  {chosen && <p className="sale-note">{summary(chosen)}</p>}
                </>
              ) : (
                <>
                  <p>
                    {patientId === null ? "Venta sin paciente" : found.exams.length ? "Todos los exámenes están anulados" : found.unreadable ? "No hay un examen que se pueda leer" : "El paciente no tiene exámenes"}
                    : la orden sale sin receta.
                  </p>
                  {/* Nothing to choose: only to accept it, when an exam could not be read. */}
                  {!choice && <Button onClick={() => { setPicked("none"); setFailure(undefined); }}>Hacerla sin receta</Button>}
                </>
              )}
              {chosen && <p className="ui-hint">Este PDF lleva la receta y sale de la app sin cifrar. Compártelo solo con el laboratorio y bórralo cuando ya no lo necesites.</p>}
              {actions("order", "Orden de laboratorio")}
            </>
          )}
        </>
      )}
    </section>
  );
}
