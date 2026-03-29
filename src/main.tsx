import ReactDOM from "react-dom/client";
import App from "./App";
import SettingsWindow from "./SettingsWindow";

const isSettings = new URLSearchParams(window.location.search).has("settings");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  isSettings ? <SettingsWindow /> : <App />,
);
