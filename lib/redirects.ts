export const protectedRoutePrefixes = ["/dashboard", "/manage", "/schedule", "/onboarding", "/captain", "/subscription", "/admin", "/mfa"];

// Old captain invite links redirect to /join, which is public.
export const publicRoutePaths = ["/captain/join"];

const allowedPrefixes = protectedRoutePrefixes.filter((path) => path !== "/mfa");

export function getSafeNextPath(value: string | null | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\") || value.includes("://") || /[\u0000-\u001f\u007f]/.test(value)) {
    return "/dashboard";
  }

  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
    const normalized = new URL(decoded, "https://ligalar.invalid");
    if (normalized.origin !== "https://ligalar.invalid" || !allowedPrefixes.some((prefix) => normalized.pathname === prefix || normalized.pathname.startsWith(`${prefix}/`))) {
      return "/dashboard";
    }
    if (decoded.includes("\\") || decoded.includes("://") || /[\u0000-\u001f\u007f]/.test(decoded) || !allowedPrefixes.some((prefix) => decoded === prefix || decoded.startsWith(`${prefix}/`) || decoded.startsWith(`${prefix}?`))) {
      return "/dashboard";
    }
  } catch {
    return "/dashboard";
  }

  return decoded;
}
