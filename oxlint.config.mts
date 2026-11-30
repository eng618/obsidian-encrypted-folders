import { configure } from '@gv-tech/oxc-config';
import { defineConfig } from 'oxlint';

/**
 * Oxlint configuration for this Obsidian plugin.
 * Uses the shared Vite preset from @gv-tech/oxc-config.
 * The preset is passed straight to `defineConfig` via `configure()` — do not wrap
 * presets in `extends`, because oxlint drops `env`, `ignorePatterns`, and `settings`
 * from extended objects.
 * https://github.com/Garcia-Ventures/oxc-config
 */
export default defineConfig(configure('vite'));
