import type { AssetType, Category } from './api'

/**
 * Canonical taxonomy shipped with the interface.
 *
 * The registry only accepts a category and asset type it already knows about,
 * so this list is the source for the registration form and for the "publish
 * missing taxonomy" action in the admin console. Ids are stable slugs: renaming
 * a label is safe, changing an id creates a new entry on chain.
 */
const TREE: Array<{ id: string; name: string; description: string; types: Array<[string, string]> }> = [
  {
    id: 'precious-metals-commodities',
    name: 'Precious Metals & Commodities',
    description: 'Bullion, metals and traded raw materials',
    types: [
      ['gold', 'Gold'],
      ['silver', 'Silver'],
      ['platinum', 'Platinum'],
      ['palladium', 'Palladium'],
      ['crude-oil', 'Crude Oil'],
    ],
  },
  {
    id: 'real-estate',
    name: 'Real Estate',
    description: 'Homes, commercial property, land and hospitality sites',
    types: [
      ['residential', 'Residential'],
      ['commercial', 'Commercial'],
      ['industrial', 'Industrial'],
      ['hospitality', 'Hospitality'],
      ['land', 'Land'],
    ],
  },
  {
    id: 'financial-instruments',
    name: 'Financial Instruments',
    description: 'Bonds, equities, fund units and private credit',
    types: [
      ['bonds', 'Bonds'],
      ['equities', 'Equities'],
      ['funds', 'Funds'],
      ['private-credit', 'Private credit'],
    ],
  },
  {
    id: 'agriculture-livestock',
    name: 'Agriculture & Livestock',
    description: 'Farmland, harvests, animals and storage',
    types: [
      ['farmland', 'Farmland'],
      ['crops', 'Crops'],
      ['livestock', 'Livestock'],
      ['orchards', 'Orchards'],
      ['cold-storage', 'Cold storage'],
    ],
  },
  {
    id: 'industrial-equipment',
    name: 'Industrial Equipment',
    description: 'Machinery, tooling and production plant',
    types: [
      ['heavy-machinery', 'Heavy machinery'],
      ['robotics', 'Robotics'],
      ['medical-equipment', 'Medical equipment'],
      ['cnc-tooling', 'CNC tooling'],
      ['process-plant', 'Process plant'],
    ],
  },
  {
    id: 'energy',
    name: 'Energy Assets',
    description: 'Generation, storage and grid equipment',
    types: [
      ['solar-array', 'Solar array'],
      ['wind-farm', 'Wind farm'],
      ['power-grid', 'Power grid'],
      ['battery-storage', 'Battery storage'],
      ['hydro-plant', 'Hydro plant'],
    ],
  },
  {
    id: 'vehicles',
    name: 'Vehicles and Fleets',
    description: 'Road, yard and off-highway vehicles',
    types: [
      ['commercial-vehicle', 'Commercial vehicle'],
      ['passenger-fleet', 'Passenger fleet'],
      ['motorcycles', 'Motorcycles'],
      ['trailers', 'Trailers'],
    ],
  },
  {
    id: 'aviation-marine',
    name: 'Aviation & Marine',
    description: 'Aircraft, rotorcraft and vessels with a registry history',
    types: [
      ['aircraft', 'Aircraft'],
      ['helicopter', 'Helicopter'],
      ['yacht', 'Yacht'],
      ['marine-vessel', 'Marine vessel'],
    ],
  },
  {
    id: 'collectibles-art',
    name: 'Collectibles & Art',
    description: 'Works of art, antiques and memorabilia',
    types: [
      ['artwork', 'Artwork'],
      ['sculpture', 'Sculpture'],
      ['antiques', 'Antiques'],
      ['memorabilia', 'Memorabilia'],
    ],
  },
  {
    id: 'watches-jewellery',
    name: 'Watches & Jewellery',
    description: 'Timepieces, jewellery and loose stones',
    types: [
      ['watches', 'Watches'],
      ['jewellery', 'Jewellery'],
      ['gemstones', 'Gemstones'],
    ],
  },
  {
    id: 'technology-hardware',
    name: 'Technology Hardware',
    description: 'Computing, networking and telecom equipment',
    types: [
      ['servers', 'Servers'],
      ['network-equipment', 'Network equipment'],
      ['telecom-equipment', 'Telecom equipment'],
    ],
  },
  {
    id: 'litecoin-native-assets',
    name: 'Litecoin Native Assets',
    description: 'Tokens and inscriptions native to Litecoin',
    types: [
      ['ltc-20', 'LTC-20'],
      ['runes', 'Runes'],
      ['ordinals', 'Ordinals'],
    ],
  },
]

export const CATEGORIES: Category[] = TREE.map(({ id, name, description }) => ({
  id,
  name,
  description,
  active: true,
  addedAt: 0,
}))

export const ASSET_TYPES: AssetType[] = TREE.flatMap((category) =>
  category.types.map(([id, name]) => ({ id, name, categoryId: category.id, active: true, addedAt: 0 })),
)
