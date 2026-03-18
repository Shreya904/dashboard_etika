import config from "./payload.config";
import { getPayload } from "payload";

const start = async () => {
  await getPayload({ config });
};

start().catch((error) => {
  console.error("Failed to start Payload CMS", error);
  process.exit(1);
});
