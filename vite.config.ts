import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    {
      name: 'cache-versioned-assets',
      apply: 'build',
      enforce: 'post',
      generateBundle(_, bundle) {
        // Workers Assets applies wildcard rules to 404s too. Only name files from this build.
        const files = Object.keys(bundle).filter((file) =>
          /^assets\/[\w-]+-[\w-]{8}\.(js|css|woff2?)$/.test(file),
        )
        this.emitFile({
          type: 'asset',
          fileName: '_headers',
          source: files
            .map((file) => `/${file}\n  Cache-Control: public, max-age=31536000, immutable\n`)
            .join(''),
        })
      },
    },
  ],
})
