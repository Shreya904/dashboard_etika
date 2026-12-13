import path from "node:path";

import { mongooseAdapter } from "@payloadcms/db-mongodb";
import { lexicalEditor } from "@payloadcms/richtext-lexical";
import { buildConfig } from "payload";

import { Bicycles } from "./collections/Bicycles";
import { BlogPosts } from "./collections/BlogPosts";
import { ContactSubmissions } from "./collections/ContactSubmissions";
import { Media } from "./collections/Media";
import { Users } from "./collections/Users";
import {
  bookingAdminComponents,
  bookingCollections,
  bookingEndpoints,
  BookingSettings,
} from "./booking";
import {
  bicyclesEndpoint,
  contactSubmissionsEndpoint,
  mediaFileByFilenameEndpoint,
  mediaFileEndpoint,
} from "./endpoints";

const parseOrigins = (value?: string): string[] => {
  if (!value) {
    return [];
  }

  return value
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
};

const localDevOrigins = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:3001",
  "http://127.0.0.1:3001",
];

const serverURL = process.env.PAYLOAD_PUBLIC_SERVER_URL;
const configuredOrigins = parseOrigins(process.env.PAYLOAD_ALLOWED_ORIGINS);
const allowedOrigins = Array.from(
  new Set([
    ...(serverURL ? [serverURL] : []),
    ...localDevOrigins,
    ...configuredOrigins,
  ]),
);

export default buildConfig({
  secret: process.env.PAYLOAD_SECRET || "replace-with-strong-secret",
  serverURL,
  cors: allowedOrigins,
  csrf: allowedOrigins,
  editor: lexicalEditor({}),
  admin: {
    user: Users.slug,
    importMap: {
      baseDir: path.resolve(process.cwd(), "src"),
    },
    components: {
      beforeDashboard: [bookingAdminComponents.overview],
    },
  },
  db: mongooseAdapter({
    url: process.env.MONGODB_URI || "",
  }),
  collections: [Users, Media, Bicycles, ContactSubmissions, BlogPosts, ...bookingCollections],
  globals: [BookingSettings],
  endpoints: [
    bicyclesEndpoint,
    contactSubmissionsEndpoint,
    mediaFileEndpoint,
    mediaFileByFilenameEndpoint,
    ...bookingEndpoints,
  ],
});
