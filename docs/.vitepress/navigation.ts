export const nav = [
  { text: 'Guide', link: '/guide/getting-started' },
  { text: 'Recipes', link: '/recipes/' },
  { text: 'API', link: '/reference/api/' },
  { text: 'README', link: '/reference/' },
]

export const sidebar = [
  {
    text: 'Guide',
    items: [{ text: 'Getting started', link: '/guide/getting-started' }],
  },
  {
    text: 'Recipes',
    items: [{ text: 'Query JSON columns', link: '/recipes/query-json-columns' }],
  },
  {
    text: 'Reference',
    items: [
      { text: 'Package README', link: '/reference/' },
      { text: 'Generated API', link: '/reference/api/' },
      { text: 'API overview', link: '/reference/api-overview' },
      { text: 'Release consumer evidence', link: '/conventions/release-consumer' },
    ],
  },
]
