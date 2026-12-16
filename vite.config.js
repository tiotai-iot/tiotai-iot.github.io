import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so the built assets resolve correctly whether this is
  // served from a GitHub Pages *project* page (username.github.io/repo/)
  // or a root/user page (username.github.io/).
  base: './',
});
