// ISO 3166-1 alpha-2 -> display name, for the Map analytics tab. Not
// exhaustive — covers the countries this US-focused trucking site is
// realistically going to see traffic from. Falls back to the raw code.
export const COUNTRY_NAMES: Record<string, string> = {
  US: "United States",
  CA: "Canada",
  MX: "Mexico",
  GB: "United Kingdom",
  IE: "Ireland",
  AU: "Australia",
  NZ: "New Zealand",
  DE: "Germany",
  FR: "France",
  ES: "Spain",
  IT: "Italy",
  NL: "Netherlands",
  PL: "Poland",
  IN: "India",
  PH: "Philippines",
  BR: "Brazil",
  NG: "Nigeria",
  ZA: "South Africa",
  PK: "Pakistan",
  BD: "Bangladesh",
  VN: "Vietnam",
  CN: "China",
  JP: "Japan",
  KR: "South Korea",
  SG: "Singapore",
  AE: "United Arab Emirates",
};

export function countryName(code: string): string {
  return COUNTRY_NAMES[code] ?? code;
}

export function countryFlag(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return "";
  const base = 0x1f1e6;
  const chars = [...code].map((c) => base + (c.charCodeAt(0) - 65));
  return String.fromCodePoint(...chars);
}
