/** The public address of the site, for search engines and shared links. */
export const SITE_URL = (process.env.NEXT_PUBLIC_APP_URL || "https://makemistakes.in").replace(
  /\/+$/,
  ""
);
