/** Where Google returns after asking for permission: hands the reply to the app and closes. Never opens the database. */
import { CHANNEL } from "../core/google/auth";

const reply = location.hash.slice(1);
// The token does not stay in the address or in the history.
history.replaceState(null, "", location.pathname);
if (reply) {
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(reply);
  channel.close();
}
window.close();
