/**
 * The public page where a patient writes their data and sends it by WhatsApp. It must never import the
 * database, access or backup code: it runs on the patient's phone and keeps nothing there.
 */
import "./zod";
import { StrictMode, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "./app.css";
import "../common/common.css";
import { applyStoreColors } from "../common/storeColors";
import { readRegistrationLink } from "../modules/patients/registration";
import { Registration } from "../modules/patients/screens/Registration";
import { DEFAULT_PALETTE } from "../modules/store/domain";

function App() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const changed = () => setHash(location.hash);
    addEventListener("hashchange", changed);
    return () => removeEventListener("hashchange", changed);
  }, []);
  const link = useMemo(() => readRegistrationLink(hash), [hash]);
  useLayoutEffect(() => {
    const { primary, accent } = link ?? {};
    applyStoreColors(primary && accent ? { primary, accent } : DEFAULT_PALETTE);
    window.theme.apply(); // the browser bar follows the header
  }, [link]);
  // Another link starts a clean form.
  return <Registration key={hash} link={link} />;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
