/** Unsplash photography (hotlinked per the Unsplash licence), the same set the mobile app uses. */
const img = (id: string, w = 1600) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=75`;

export const photos = {
  hikers: img('photo-1621414050946-1b936a78491f'),
  hellsGateRoad: img('photo-1666584202188-0289c70558fe'),
  savanna: img('photo-1535940360221-641a69c43bac'),
  cyclingSunset: img('photo-1505814079773-a76e8dbb4204'),
  nairobi: img('photo-1611348524140-53c9a25263d6', 1200),
  tent: img('photo-1571636240366-1606c4a13f55', 1200),
  waterfall: img('photo-1651754164251-27e7017c8ede', 1200),
  summit: img('photo-1715418316930-b047972a5d0e', 1200),
};
