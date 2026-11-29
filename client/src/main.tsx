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
