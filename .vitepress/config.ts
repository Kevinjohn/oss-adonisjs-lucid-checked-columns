import { defineConfig } from 'vitepress'
import { registerGitHubLinkRewriter, repository } from './github_links.ts'
import { nav, sidebar } from './navigation.ts'

export default defineConfig({
  srcDir: 'docs',
  outDir: 'docs/.vitepress/dist',
  cacheDir: 'docs/.vitepress/cache',
  title: 'Lucid Checked Columns',
  description: 'Checked JSON, ISO date, and ISO timestamp columns for AdonisJS 7 Lucid models',
  base: '/oss-adonisjs-lucid-checked-columns/',
  cleanUrls: true,
  lastUpdated: true,
  srcExclude: ['maintainers/**'],
  rewrites: { 'README.md': 'index.md', 'reference/README.md': 'reference/index.md' },
  markdown: { config: registerGitHubLinkRewriter },
  transformPageData(pageData) {
    if (pageData.relativePath.startsWith('reference/api/')) {
      pageData.frontmatter.editLink = false
    }
  },
  themeConfig: {
    search: { provider: 'local' },
    socialLinks: [{ icon: 'github', link: repository }],
    editLink: { pattern: `${repository}/edit/main/docs/:path` },
    nav,
    sidebar,
  },
})
