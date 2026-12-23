import { Toast as Base } from "@base-ui/react/toast";

const manager = Base.createToastManager();

/** Shows a short notice. A new one replaces the one on screen. */
export const notify = (message: string) => { manager.add({ id: "notice", title: message, timeout: 3500 }); };
export const clearNotices = () => manager.close();

function Notices() {
  return Base.useToastManager().toasts.map((toast) => (
    <Base.Root key={toast.id} toast={toast} className="ui-toast">
      <Base.Title render={<p />} />
    </Base.Root>
  ));
}

/** Render once, at the root of the app. */
export function Toaster() {
  return (
    <Base.Provider toastManager={manager}>
      <Base.Portal>
        <Base.Viewport className="ui-toasts" role="status" aria-label="Avisos">
          <Notices />
        </Base.Viewport>
      </Base.Portal>
    </Base.Provider>
  );
}
