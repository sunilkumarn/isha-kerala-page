import type { MetadataRoute } from "next";

// Keeps well-behaved crawlers out of private and per-request pages.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/admin",
          "/scheduling",
          "/api/",
          "/share-program/",
          "/upcoming/",
        ],
      },
    ],
  };
}
