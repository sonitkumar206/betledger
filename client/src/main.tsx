// React entry point — mounts <App /> into the #root element.
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css"; // Tailwind + app styles

// The app uses hash-based routing (wouter), so make sure a hash exists
// on first load — otherwise the router has no route to match.
if (!window.location.hash) {
  window.location.hash = "#/";
}

// Render the whole application tree.
createRoot(document.getElementById("root")!).render(<App />);

// Register the service worker so the site can be installed on a phone home screen.
if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
