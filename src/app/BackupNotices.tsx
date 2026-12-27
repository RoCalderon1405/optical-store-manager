/** What the person is told about their backups, under the header. */
import { Button } from "../common/Button";
import { DRIVE_SCOPE, hasPermission, isConfigured } from "../core/google/auth";
import type { createBackupSession } from "../modules/backup/use-cases";

export function BackupNotices({ status, backup, onBackup }: {
  status: ReturnType<ReturnType<typeof createBackupSession>["status"]>;
  /** Respaldo is on screen. */
  backup: boolean;
  onBackup: () => void;
}) {
  const { newer, overdue, unstored, connected } = status;
  return (
    <>
      {overdue && (
        <div className="shell-warning" role="alert">
          <p><b>{unstored ? "Tienes cambios sin respaldar." : "Llevas 3 días o más sin respaldar tus cambios."}</b> Si este dispositivo se pierde o se daña, se pierden.</p>
          {!backup && <Button variant="solid" onClick={onBackup}>Respaldar ahora</Button>}
        </div>
      )}
      {newer && !backup && (
        <div className="shell-notice" role="status">
          <p>Hay datos más nuevos en tu Drive.</p>
          <Button onClick={onBackup}>Ir a Respaldo</Button>
        </div>
      )}
      {/* Only the most important notice. Asking Google needs a tap, which is in Respaldo. */}
      {!backup && !overdue && !newer && connected && isConfigured() && !hasPermission(DRIVE_SCOPE) && (
        <div className="shell-notice" role="status">
          <p>El permiso de Google terminó: tus cambios ya no se respaldan solos.</p>
          <Button onClick={onBackup}>Buscar cambios</Button>
        </div>
      )}
    </>
  );
}
