const nextConfig = {
  // The old /admin pages moved into /scheduling. Old bookmarks open the matching page.
  async redirects() {
    const s = "/scheduling/settings";
    return [
      { source: "/admin/sessions", destination: `${s}/website-sessions`, permanent: false },
      { source: "/admin/programs", destination: `${s}/website-programs`, permanent: false },
      { source: "/admin/cities", destination: `${s}/centre-images`, permanent: false },
      { source: "/admin/venues", destination: `${s}/venues`, permanent: false },
      { source: "/admin/contacts", destination: `${s}/contacts`, permanent: false },
      { source: "/admin/volunteering", destination: `${s}/volunteering`, permanent: false },
      { source: "/admin/:path*", destination: "/scheduling", permanent: false },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'vmndfnxalmvwshqrqguk.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
    ],
  },
};

module.exports = nextConfig;
