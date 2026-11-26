import { createRoot } from "react-dom/client";
import { Terminal } from "./components/terminal/Terminal";
import "./styles.css";

createRoot(document.getElementById("app")!).render(<Terminal />);
