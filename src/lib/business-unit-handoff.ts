import "server-only";

import { headers } from "next/headers";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getAdministrativeAppUrl } from "@/lib/domains";

const payloadSchema = z.object({
  accessToken: z.string().min(20),
  refreshToken: z.string().min(1),
  businessUnitId: z.uuid(),
  destination: z.enum(["ASSISTANCE", "DELIVERY"]),
});

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function getEncryptionKey(): string {
  const value = process.env.NEXT_SERVER_ACTIONS_ENCRYPTION_KEY?.trim();
  if (!value) throw new Error("NEXT_SERVER_ACTIONS_ENCRYPTION_KEY não configurada");
  return value;
}

async function importKey(): Promise<CryptoKey> {
  const keyBytes = base64UrlDecode(getEncryptionKey());
  if (keyBytes.byteLength !== 32) throw new Error("Chave de handoff inválida");
  return crypto.subtle.importKey("raw", keyBytes as unknown as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function keyFingerprint(): Promise<string> {
  return (await sha256Hex(getEncryptionKey())).slice(0, 16);
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function randomHandoffCode(): Promise<string> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

export async function getBrowserBinding(destination: "ASSISTANCE" | "DELIVERY"): Promise<string> {
  const requestHeaders = await headers();
  const material = [
    destination,
    requestHeaders.get("user-agent") ?? "",
    requestHeaders.get("sec-ch-ua") ?? "",
    requestHeaders.get("accept-language") ?? "",
  ].join("\n");
  return sha256Hex(material);
}

export async function encryptPayload(payload: z.infer<typeof payloadSchema>): Promise<string> {
  const validated = payloadSchema.parse(payload);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await importKey(),
    encoder.encode(JSON.stringify(validated)) as unknown as BufferSource,
  );
  return `v1.${await keyFingerprint()}.${base64UrlEncode(iv)}.${base64UrlEncode(new Uint8Array(encrypted))}`;
}

export async function decryptPayload(value: string): Promise<z.infer<typeof payloadSchema>> {
  const parts = value.split(".");
  if (parts[0] === "v1" && parts[1] !== await keyFingerprint()) {
    throw new Error("HANDOFF_KEY_MISMATCH");
  }
  const [ivValue, encryptedValue] = parts[0] === "v1" ? [parts[2], parts[3]] : parts;
  if (!ivValue || !encryptedValue) throw new Error("Handoff inválido");
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64UrlDecode(ivValue) as unknown as BufferSource },
    await importKey(),
    base64UrlDecode(encryptedValue) as unknown as BufferSource,
  );
  return payloadSchema.parse(JSON.parse(decoder.decode(decrypted)));
}

export async function issueBusinessUnitHandoff(
  businessUnitId: string,
  destination: "ASSISTANCE" | "DELIVERY",
): Promise<string> {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token || !session.refresh_token) throw new Error("Sessão expirada");

  const code = await randomHandoffCode();
  const codeHash = await sha256Hex(code);
  const browserBinding = await getBrowserBinding(destination);
  const encryptedPayload = await encryptPayload({
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    businessUnitId,
    destination,
  });
  const expiresAt = new Date(Date.now() + 2 * 60 * 1000).toISOString();
  const { error } = await supabase.rpc("issue_business_unit_handoff", {
    p_code_hash: codeHash,
    p_business_unit_id: businessUnitId,
    p_destination: destination,
    p_browser_binding: browserBinding,
    p_encrypted_payload: encryptedPayload,
    p_expires_at: expiresAt,
  });
  if (error) throw new Error("Não foi possível preparar a troca de ambiente");

  const path = `/auth/unit-switch?code=${encodeURIComponent(code)}`;
  return `${getAdministrativeAppUrl(destination === "DELIVERY" ? "STORE_DELIVERY" : "TECHNICAL_ASSISTANCE", path)}`;
}
