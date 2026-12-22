import { configPkg } from '@adonisjs/eslint-config'

export default configPkg({
  ignores: [
    'build/**',
    'tmp/**',
    'tests/fixtures/**',
    'docs/.vitepress/cache/**',
    'docs/.vitepress/dist/**',
  ],
})
