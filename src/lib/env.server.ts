import "server-only";

import { z } from "zod";

const optionalTrimmed = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().trim().min(1).optional(),
);

const optionalUrl = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.url().optional(),
);

const optionalUuid = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.uuid().optional(),
);

const serverEnvSchema = z.object({
  APP_URL: z.url(),
  DELIVERY_APP_URL: optionalUrl,
  MH_PUBLIC_URL: optionalUrl,
  STORE_PUBLIC_URL: optionalUrl,
  STORE_CATALOG_SLUG: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9][a-z0-9-]{1,120}$/)
      .optional(),
  ),
  STORE_ORGANIZATION_ID: optionalUuid,
  STORE_BUSINESS_UNIT_ID: optionalUuid,
  ALLOWED_LEGACY_HOSTS: optionalTrimmed,
  CRON_SECRET: z.string().min(32).optional(),
  DEVICE_SECRET_KEY: z.string().min(1).optional(),
  DEVICE_SECRET_KEY_ID: z.string().min(1).optional(),
  SENTRY_DSN: optionalUrl,
});

export function getServerEnv() {
  return serverEnvSchema.parse({
    APP_URL: process.env.APP_URL,
    DELIVERY_APP_URL: process.env.DELIVERY_APP_URL,
    MH_PUBLIC_URL: process.env.MH_PUBLIC_URL,
    STORE_PUBLIC_URL: process.env.STORE_PUBLIC_URL,
    STORE_CATALOG_SLUG: process.env.STORE_CATALOG_SLUG,
    STORE_ORGANIZATION_ID: process.env.STORE_ORGANIZATION_ID,
    STORE_BUSINESS_UNIT_ID: process.env.STORE_BUSINESS_UNIT_ID,
    ALLOWED_LEGACY_HOSTS: process.env.ALLOWED_LEGACY_HOSTS,
    CRON_SECRET: process.env.CRON_SECRET,
    DEVICE_SECRET_KEY: process.env.DEVICE_SECRET_KEY,
    DEVICE_SECRET_KEY_ID: process.env.DEVICE_SECRET_KEY_ID,
    SENTRY_DSN: process.env.SENTRY_DSN,
  });
}
