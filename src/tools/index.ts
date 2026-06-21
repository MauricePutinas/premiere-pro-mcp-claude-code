/** Aggregate every tool group into one ordered catalog. */
import type { ToolDef } from "./_kit.js";
import { lifecycleTools } from "./lifecycle.tools.js";
import { projectTools } from "./project.tools.js";
import { mediaTools } from "./media.tools.js";
import { sequenceTools } from "./sequence.tools.js";
import { exportTools } from "./export.tools.js";
import { fileTools } from "./files.tools.js";
import { uiTools } from "./ui.tools.js";
import { advancedTools } from "./advanced.tools.js";
import { workflowTools } from "./workflow.tools.js";
import { editTools } from "./edit.tools.js";
import { buildTools } from "./build.tools.js";
import { directorTools } from "./director.tools.js";
import { beatsTools } from "./beats.tools.js";
import { cutTools } from "./cut.tools.js";
import { setupTools } from "./setup.tools.js";

export const allTools: ToolDef[] = [
  ...setupTools,
  ...lifecycleTools,
  ...projectTools,
  ...mediaTools,
  ...sequenceTools,
  ...editTools,
  ...exportTools,
  ...buildTools,
  ...directorTools,
  ...beatsTools,
  ...cutTools,
  ...fileTools,
  ...uiTools,
  ...advancedTools,
  ...workflowTools,
];
