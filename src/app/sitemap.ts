import type { MetadataRoute } from "next";
import { legalDocuments } from "@/lib/legalConfig";
import { SITE_URL } from "@/lib/siteUrl";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: SITE_URL, priority: 1 },
    { url: `${SITE_URL}/pricing`, priority: 0.8 },
    ...legalDocuments.map((document) => ({
      url: `${SITE_URL}${document.route}`,
      lastModified: document.lastUpdated,
      priority: 0.2,
    })),
  ];
}
