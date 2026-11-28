export function isInternalPreviewEnabled() {
  const localDevelopment = process.env.NODE_ENV !== "production";
  const explicitlyEnabled = localDevelopment
    ? process.env.NEXT_PUBLIC_INTERNAL_PREVIEW === "true"
    : process.env.INTERNAL_PREVIEW_ENABLED === "true";
  const allowedEnvironment = localDevelopment || process.env.VERCEL_ENV === "preview";
  return explicitlyEnabled && allowedEnvironment;
}

