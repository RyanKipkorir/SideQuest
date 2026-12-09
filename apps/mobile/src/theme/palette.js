/**
 * SideQuest colour palette — single source of truth.
 *
 * Brand colours were sampled from the Nickelfox "Fitness App" Figma community
 * cover (the four most frequent colours in the artwork):
 *   #BBF246 lime · #192126 charcoal · #F7F6FB mist · #FFFFFF white
 *   plus #CFFF52 (highlight lime) and #383F45 (slate).
 * Everything else is derived from those so the whole app can be re-skinned here.
 *
 * Plain CommonJS so both tailwind.config.js and TypeScript can import it.
 */
const palette = {
  background: '#F7F6FB',
  foreground: '#192126',

  card: '#FFFFFF',
  cardForeground: '#192126',

  // Lime is a fill colour. Put charcoal text on it, never lime text on white.
  primary: '#BBF246',
  primaryForeground: '#192126',

  // Charcoal surfaces: hero overlays, wallet card, nav bar, epic quests.
  secondary: '#192126',
  secondaryForeground: '#FFFFFF',

  muted: '#EEEDF3',
  mutedForeground: '#6B7177',

  accent: '#CFFF52',
  accentForeground: '#192126',

  border: '#E7E6EE',
  input: '#E7E6EE',
  ring: '#9BCB2E',

  slate: '#383F45',
  slateForeground: '#C9CDD1',

  success: '#1F9D57',
  successForeground: '#FFFFFF',
  warning: '#E89B0C',
  warningForeground: '#192126',
  destructive: '#E5484D',
  destructiveForeground: '#FFFFFF',

  // Difficulty scale for badges and markers
  difficultyEasy: '#1F9D57',
  difficultyModerate: '#E89B0C',
  difficultyHard: '#E5484D',
  difficultyEpic: '#7C5CFA',

  // Map surface (web fallback + marker halos)
  mapLand: '#EEF0E6',
  mapWater: '#CFE3EE',
  mapPark: '#D9EBC4',
  mapRoad: '#FFFFFF',
};

module.exports = { palette };
