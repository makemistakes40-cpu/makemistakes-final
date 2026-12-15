import type { DateRangePreset, PaginationParams, ResolvedDateRange } from "./types";

const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 20;

export function parsePagination(searchParams: URLSearchParams): PaginationParams {
  const rawPage = Number.parseInt(searchParams.get("page") || "1", 10);
  const rawSize = Number.parseInt(searchParams.get("pageSize") || String(DEFAULT_PAGE_SIZE), 10);

  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const pageSize =
    Number.isFinite(rawSize) && rawSize >= 1 ? Math.min(rawSize, MAX_PAGE_SIZE) : DEFAULT_PAGE_SIZE;

  return {
    page,
    pageSize,
    skip: (page - 1) * pageSize,
  };
}

export function resolveDateRange(
  searchParams: URLSearchParams,
  now = new Date()
): ResolvedDateRange {
  const rawPreset = (searchParams.get("range") || "30d").trim().toLowerCase();
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);

  if (rawPreset === "custom") {
    const rawFrom = searchParams.get("from");
    const rawTo = searchParams.get("to");
    const parsedFrom = rawFrom ? new Date(rawFrom) : null;
    const parsedTo = rawTo ? new Date(rawTo) : null;
    if (
      parsedFrom &&
      parsedTo &&
      !Number.isNaN(parsedFrom.getTime()) &&
      !Number.isNaN(parsedTo.getTime()) &&
      parsedFrom <= parsedTo
    ) {
      parsedFrom.setHours(0, 0, 0, 0);
      parsedTo.setHours(23, 59, 59, 999);
      return {
        preset: "custom",
        from: parsedFrom,
        to: parsedTo,
        fromIso: parsedFrom.toISOString(),
        toIso: parsedTo.toISOString(),
      };
    }
  }

  let preset: DateRangePreset = "30d";
  let days = 30;
  if (rawPreset === "today") {
    preset = "today";
    days = 0;
  } else if (rawPreset === "7d") {
    preset = "7d";
    days = 7;
  } else if (rawPreset === "90d") {
    preset = "90d";
    days = 90;
  }

  const from = new Date(now);
  if (days > 0) {
    from.setDate(from.getDate() - (days - 1));
  }
  from.setHours(0, 0, 0, 0);

  return {
    preset,
    from,
    to: endOfToday,
    fromIso: from.toISOString(),
    toIso: endOfToday.toISOString(),
  };
}

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function normalizeEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}
