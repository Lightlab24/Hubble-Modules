// The Router page's Settings tab alone, in the preview (preview.mts builds it from this file).
// The frame session mounts SettingsView in the Router page's own Settings tab; this is the same
// component, inside the same `.router-view` box, with the page's own Automatic Take saved as the
// Router page saves it and the connection read again each second for its status.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { attachPage } from "@hubble/module-sdk/page-kit";
import { connectModuleFrontend } from "@hubble/module-sdk/frontend";
import { SettingsView } from "../src/frontend/SettingsView.js";
import { showFailure } from "../src/frontend/failure-toast.js";
import { PreferenceSaveQueue } from "../src/frontend/preference-save-queue.js";
import type { ConnectionView } from "../src/frontend/connection-view.js";
import "../src/frontend/page.css";
import "../src/frontend/router.css";

const bridge = await connectModuleFrontend(window);
await attachPage({ root: document.body });
const first = (await bridge.call("settings")) as unknown as {
  connection: ConnectionView;
  automaticTake?: boolean;
};

function Preview(): React.JSX.Element {
  const [connection, setConnection] = useState(first.connection);
  const [automaticTake, setAutomaticTake] = useState(
    first.automaticTake === true,
  );
  const [queue] = useState(
    () =>
      new PreferenceSaveQueue(
        first.automaticTake === true,
        (enabled) => bridge.call("set-automatic-take", enabled),
        setAutomaticTake,
        (reason) =>
          showFailure(`Router page Automatic Take wasn't saved: ${reason}`),
      ),
  );
  useEffect(() => {
    const timer = setInterval(() => {
      void bridge.call("settings").then(
        (value) =>
          setConnection(
            (value as unknown as { connection: ConnectionView }).connection,
          ),
        () => {},
      );
    }, 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <main className="router-page">
      <div className="router-view">
        <div className="router-body">
          <SettingsView
            bridge={bridge}
            connection={connection}
            automaticTake={automaticTake}
            onAutomaticTakeChange={(enabled) => {
              void queue.set(enabled);
            }}
            onNameLevels={() => console.info("Name levels opens the Names tab")}
            failed={showFailure}
          />
        </div>
      </div>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<Preview />);
