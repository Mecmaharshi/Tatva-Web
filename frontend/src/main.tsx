import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { installEffects } from "./effects";
import "./styles.css";

installEffects();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
