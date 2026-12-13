// The only file that reaches into the rest of your CMS project.
// If your folders are named differently, change these three import paths and nothing else.
export { isAdmin, isEditorOrAdmin } from "../access/roles";
export { checkRateLimit } from "../utils/rateLimit";
