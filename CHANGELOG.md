# Changelog

## [1.7.13](https://github.com/eng618/obsidian-encrypted-folders/compare/1.7.12...1.7.13) (2026-12-29)


### Miscellaneous Chores

* **deps-dev:** Bump vite from 8.4.5 to 8.4.6 in the dev-tooling group ([#167](https://github.com/eng618/obsidian-encrypted-folders/issues/167)) ([a3218e0](https://github.com/eng618/obsidian-encrypted-folders/commit/a3218e070dc26a5951c268e18ce97d95214724a9))

## [1.7.12](https://github.com/eng618/obsidian-encrypted-folders/compare/1.7.11...1.7.12) (2026-12-22)


### Code Refactoring

* Centralize folder sessions and cache runtime protection status ([d15199d](https://github.com/eng618/obsidian-encrypted-folders/commit/d15199d9f580bb3780772ff6d50139e8bd0ce9e4))
* Guard prompt retries and separate menus and settings ([0c8a121](https://github.com/eng618/obsidian-encrypted-folders/commit/0c8a121580bd3491cf6e5a7a6035846d81cac69f))
* Isolate folder discovery and locked README rendering ([d612ba3](https://github.com/eng618/obsidian-encrypted-folders/commit/d612ba373c11f4ed782841d4c8a4a770b14a49c9))
* Isolate master rotation and folder password management ([42f2dbf](https://github.com/eng618/obsidian-encrypted-folders/commit/42f2dbffbca07dba06234b9821b64ff815277485))
* Separate encrypted file processing and binary format ([df7931b](https://github.com/eng618/obsidian-encrypted-folders/commit/df7931b1217f0d1c4ba63278272435a1163f08b0))
* Share guarded folder restoration and typed operation outcomes ([56cd1d2](https://github.com/eng618/obsidian-encrypted-folders/commit/56cd1d2902ee58719a87f5b51aadef52486863cd))


### Tests

* Enforce coverage and verify targeted status updates and prompt disposal ([8b27598](https://github.com/eng618/obsidian-encrypted-folders/commit/8b27598ca75a45c76870fd02d0540db8c51734ae))
* Split folder and master workflows and preserve a pre-refactor vault fixture ([58e8162](https://github.com/eng618/obsidian-encrypted-folders/commit/58e8162b4e7451dcee63cd0a4404eabc5132f1b2))


### Build System

* Align CI and Bun validation and isolate vault deployment ([2573623](https://github.com/eng618/obsidian-encrypted-folders/commit/2573623b9c0aa4aaba5f5e2298f868b5915da9a3))

## [1.7.11](https://github.com/eng618/obsidian-encrypted-folders/compare/1.7.10...1.7.11) (2026-12-22)


### Features

* Add explorer indicators and warning notices for unencrypted files in locked folders ([cde3542](https://github.com/eng618/obsidian-encrypted-folders/commit/cde3542b0b4571903cef696ea516f4741e4fca60))


### Miscellaneous Chores

* **deps-dev:** Bump fast-check from 4.11.0 to 5.0.1 ([#163](https://github.com/eng618/obsidian-encrypted-folders/issues/163)) ([d39a747](https://github.com/eng618/obsidian-encrypted-folders/commit/d39a747ea44c13627a232fd25236fde136cc5f05))
* **deps-dev:** Bump jsdom from 31.2.0 to 31.3.0 in the testing group ([#162](https://github.com/eng618/obsidian-encrypted-folders/issues/162)) ([0cde2ff](https://github.com/eng618/obsidian-encrypted-folders/commit/0cde2fff2e9916845533449453ebf7cc7a4f8ac9))
* **deps-dev:** Bump the dev-tooling group across 1 directory with 4 updates ([#161](https://github.com/eng618/obsidian-encrypted-folders/issues/161)) ([1b3e652](https://github.com/eng618/obsidian-encrypted-folders/commit/1b3e6522320e22899f3af0bc82d550998cdc9577))
* **deps:** Update devDependencies ([3c76661](https://github.com/eng618/obsidian-encrypted-folders/commit/3c76661029e330156b6f5ff89fa59a88574a5d40))

## [1.7.10](https://github.com/eng618/obsidian-encrypted-folders/compare/1.7.9...1.7.10) (2026-12-15)


### Features

* Add post-quantum schema agility and key-wrap abstraction (Tier 2) ([e82ab99](https://github.com/eng618/obsidian-encrypted-folders/commit/e82ab994401b1cfaf9317eaf85aa500d28847549))


### Bug Fixes

* Enforce iteration floor and add MAC on master-password record ([d6933e7](https://github.com/eng618/obsidian-encrypted-folders/commit/d6933e795851f7f7348ce72f4bbaff148268f1ff))


### Code Refactoring

* Make file deletion callback asynchronous in FileService initialization ([60451f4](https://github.com/eng618/obsidian-encrypted-folders/commit/60451f47946d026b38d29115e3af4d70a87a611a))


### Documentation

* Record quantum/post-quantum posture in threat model ([fcbd482](https://github.com/eng618/obsidian-encrypted-folders/commit/fcbd482f3d2607d205a3e6d53c4024b24094c0dc))

## [1.7.9](https://github.com/eng618/obsidian-encrypted-folders/compare/1.7.8...1.7.9) (2026-12-14)


### Miscellaneous Chores

* **deps-dev:** Bump jsdom from 31.0.1 to 31.2.0 in the testing group ([#158](https://github.com/eng618/obsidian-encrypted-folders/issues/158)) ([802c4db](https://github.com/eng618/obsidian-encrypted-folders/commit/802c4db939282981e3711b34156384023f941be4))
* **deps-dev:** Bump the dev-tooling group with 6 updates ([#157](https://github.com/eng618/obsidian-encrypted-folders/issues/157)) ([062511d](https://github.com/eng618/obsidian-encrypted-folders/commit/062511dc478b2ce64747f1d0efe39d1c9c1b1fed))

## [1.7.8](https://github.com/eng618/obsidian-encrypted-folders/compare/1.7.7...1.7.8) (2026-12-08)


### Miscellaneous Chores

* **deps-dev:** Bump obsidian from 1.14.4 to 1.16.0 ([#155](https://github.com/eng618/obsidian-encrypted-folders/issues/155)) ([5d9826b](https://github.com/eng618/obsidian-encrypted-folders/commit/5d9826b5e5cdc0f0dd657e56cbfa6008104efbdf))
* **deps-dev:** Bump the dev-tooling group across 1 directory with 4 updates ([#154](https://github.com/eng618/obsidian-encrypted-folders/issues/154)) ([2ae3ef0](https://github.com/eng618/obsidian-encrypted-folders/commit/2ae3ef0690c0ee56499bcb5766d8980e816ffb9b))

## [1.7.7](https://github.com/eng618/obsidian-encrypted-folders/compare/1.7.6...1.7.7) (2026-11-30)


### Documentation

* Add GitNexus CLI and debugging skills documentation ([bad70cd](https://github.com/eng618/obsidian-encrypted-folders/commit/bad70cd7467826e168a5e305c7dca3402247dab3))


### Miscellaneous Chores

* **deps-dev:** Bump @gv-tech/oxc-config from 1.4.0 to 1.6.0 ([#146](https://github.com/eng618/obsidian-encrypted-folders/issues/146)) ([28272f4](https://github.com/eng618/obsidian-encrypted-folders/commit/28272f45643b02a440a6803c27a04dbedd8c1cfd))
* **deps-dev:** Bump @vitest/coverage-v8 from 5.1.0 to 5.1.1 ([#145](https://github.com/eng618/obsidian-encrypted-folders/issues/145)) ([a3706d0](https://github.com/eng618/obsidian-encrypted-folders/commit/a3706d0299744d0670dcb7a241772c65baf20db9))
* **deps-dev:** Bump fast-check from 4.10.2 to 4.10.3 ([#140](https://github.com/eng618/obsidian-encrypted-folders/issues/140)) ([cc96442](https://github.com/eng618/obsidian-encrypted-folders/commit/cc964423366852ad1b608243fa88be1c9851723b))
* **deps-dev:** Bump fast-check from 4.10.3 to 4.11.0 ([#147](https://github.com/eng618/obsidian-encrypted-folders/issues/147)) ([f36fba3](https://github.com/eng618/obsidian-encrypted-folders/commit/f36fba3ae8f9b11e114994cd24e98b6d5c6a7072))
* **deps-dev:** Bump jsdom from 31.0.0 to 31.0.1 ([#139](https://github.com/eng618/obsidian-encrypted-folders/issues/139)) ([192da50](https://github.com/eng618/obsidian-encrypted-folders/commit/192da5028903fbc8f0e7dbcc7174665885119d3d))
* **deps-dev:** Bump lint-staged from 17.6.0 to 17.6.1 ([#141](https://github.com/eng618/obsidian-encrypted-folders/issues/141)) ([df4a2e9](https://github.com/eng618/obsidian-encrypted-folders/commit/df4a2e9bd6dd844c2ee608b7f02bd6182bee9df4))
* **deps-dev:** Bump oxfmt from 0.77.0 to 0.79.0 ([#142](https://github.com/eng618/obsidian-encrypted-folders/issues/142)) ([83e2e2c](https://github.com/eng618/obsidian-encrypted-folders/commit/83e2e2cf07ddce547f816571c6c220e0b9608c83))
* **deps-dev:** Bump oxfmt from 0.79.0 to 0.80.0 ([#152](https://github.com/eng618/obsidian-encrypted-folders/issues/152)) ([1546016](https://github.com/eng618/obsidian-encrypted-folders/commit/15460166260015e826f6b1755baff2297076651a))
* **deps-dev:** Bump oxlint from 1.93.0 to 1.94.0 ([#143](https://github.com/eng618/obsidian-encrypted-folders/issues/143)) ([cfb6dca](https://github.com/eng618/obsidian-encrypted-folders/commit/cfb6dca45a9a5c51fe9fcf2ca4ae017bfbceed06))
* **deps-dev:** Bump the dev-tooling group with 6 updates ([#153](https://github.com/eng618/obsidian-encrypted-folders/issues/153)) ([1f03c59](https://github.com/eng618/obsidian-encrypted-folders/commit/1f03c596dd7790597b512adba1e0e1682a4e4fbf))
* **deps-dev:** Bump vitest from 5.1.0 to 5.1.1 ([#144](https://github.com/eng618/obsidian-encrypted-folders/issues/144)) ([663496b](https://github.com/eng618/obsidian-encrypted-folders/commit/663496bcf83f8af9149285502ee892c363273219))
* Update dependabot configuration with schedule and grouping rules ([cc441ff](https://github.com/eng618/obsidian-encrypted-folders/commit/cc441ff3eecf9e95a2af1ac8222e6f367554c269))

## [1.7.6](https://github.com/eng618/obsidian-encrypted-folders/compare/1.7.5...1.7.6) (2026-11-13)


### Miscellaneous Chores

* **deps-dev:** Bump jsdom from 30.1.3 to 31.0.0 ([#129](https://github.com/eng618/obsidian-encrypted-folders/issues/129)) ([61bc99c](https://github.com/eng618/obsidian-encrypted-folders/commit/61bc99c6a0c62c927d0bfbf7d6757c052ab3b9cf))
* **deps-dev:** Bump oxfmt from 0.75.0 to 0.77.0 ([#127](https://github.com/eng618/obsidian-encrypted-folders/issues/127)) ([58f66f3](https://github.com/eng618/obsidian-encrypted-folders/commit/58f66f3f99a5b0ef5ffc82e56b4bd385b8785d4c))

## [1.7.5](https://github.com/eng618/obsidian-encrypted-folders/compare/1.7.4...1.7.5) (2026-11-11)


### Features

* **telemetry:** Enhance telemetry service with project credentials and improved event tracking ([f5bf46b](https://github.com/eng618/obsidian-encrypted-folders/commit/f5bf46b56c6dc7bf604d298f20f9464872679da9))


### Miscellaneous Chores

* **deps:** Update development dependencies to latest versions ([6e0138a](https://github.com/eng618/obsidian-encrypted-folders/commit/6e0138a1b032352ff4f95ce01ff7e7afba5214bd))

## [1.7.4](https://github.com/eng618/obsidian-encrypted-folders/compare/1.7.3...1.7.4) (2026-11-01)


### Code Refactoring

* Update dependencies and build configuration to use bun and oxlint ([0460cb9](https://github.com/eng618/obsidian-encrypted-folders/commit/0460cb90508bb5e424a512a565a29c9b30d78c55))


### Styles

* Fix type import formatting across multiple files ([1f819eb](https://github.com/eng618/obsidian-encrypted-folders/commit/1f819eb7959d55c3ce11c74dce029de0cb73340e))


### Miscellaneous Chores

* **deps:** Bump actions/attest-build-provenance from 2 to 4 ([#124](https://github.com/eng618/obsidian-encrypted-folders/issues/124)) ([81ff2f2](https://github.com/eng618/obsidian-encrypted-folders/commit/81ff2f28c9e0d0e29f3b3952b158640bc99c6a85))

## [1.7.3](https://github.com/eng618/obsidian-encrypted-folders/compare/1.7.2...1.7.3) (2026-10-31)


### Features

* Add optional vault-wide master password and custom password labels ([94f734b](https://github.com/eng618/obsidian-encrypted-folders/commit/94f734b7fb5d8f5b267c96eceeb3beac44ede258))
* Add rollback-safe master password rotation and prevent unsafe key removal ([3f607b1](https://github.com/eng618/obsidian-encrypted-folders/commit/3f607b1438463541f372d80fceb57c0774138cd2))


### Code Refactoring

* Enable isolated modules and type-only imports for cleaner builds ([b72e49b](https://github.com/eng618/obsidian-encrypted-folders/commit/b72e49bcee17bd4322582b18b2f220ad4704ecfb))
* Migrate linting and formatting from eslint and prettier to oxlint and oxfmt ([c01cdc2](https://github.com/eng618/obsidian-encrypted-folders/commit/c01cdc20340d9197ca2519b1908d97f2b146866e))
* Update codebase for oxlint compliance and type safety improvements ([de7951b](https://github.com/eng618/obsidian-encrypted-folders/commit/de7951b0ab00aee3343ef97434c1b6bd8037593e))


### Styles

* Add blank line after import statements across codebase ([d83e80d](https://github.com/eng618/obsidian-encrypted-folders/commit/d83e80d2eb78a980af28eec2d3d70aafb71a8ee8))


### Miscellaneous Chores

* Add oxfmt unmatched pattern flag and increase test timeout ([4e0450c](https://github.com/eng618/obsidian-encrypted-folders/commit/4e0450cb023a9f85e98963ee4a654c7b397a69b7))

## [1.7.2](https://github.com/eng618/obsidian-encrypted-folders/compare/1.7.1...1.7.2) (2026-09-09)


### Features

* Implement anonymous telemetry tracking for core plugin lifecycle and folder operations ([8865c43](https://github.com/eng618/obsidian-encrypted-folders/commit/8865c43157db2da3227c58b1a30f4742c614a7a5))
* Implement modular folder management, processing coordinators, and menu-based folder encryption controls. ([12d0d70](https://github.com/eng618/obsidian-encrypted-folders/commit/12d0d7086b19c59ed7b8c720aa6b95545f8abe14))
* Implement split KDF and session-based derivation caching to reduce PBKDF2 costs during folder unlock. ([742a643](https://github.com/eng618/obsidian-encrypted-folders/commit/742a6432c1085196bb87db263493a642561bf9c1))


### Bug Fixes

* Improve error handling and cleanup for encrypted file operations and partial folder unlocks ([eab5201](https://github.com/eng618/obsidian-encrypted-folders/commit/eab52014c89dee106cc85414d67320279265880e))


### Code Refactoring

* Add strict metadata validation, secure constant-time MAC comparison, and automated legacy MAC migration ([7d28983](https://github.com/eng618/obsidian-encrypted-folders/commit/7d28983197a484ef147eef095bbbbcd8a5df333a))
* Optimize folder sync performance, improve idle lock efficiency, and enhance error handling during file promotion ([b0ff9e5](https://github.com/eng618/obsidian-encrypted-folders/commit/b0ff9e5ffdda79a7f4cb01466d42d5c6f2ad3807))


### Documentation

* Reorganize and expand documentation suite with new category structure and standardized explanations. ([569dbe1](https://github.com/eng618/obsidian-encrypted-folders/commit/569dbe1bbc6a36d3802b287cbde62a8417b0f0bb))


### Miscellaneous Chores

* Update release-please configuration with versioning policy and custom changelog sections ([eeb9a57](https://github.com/eng618/obsidian-encrypted-folders/commit/eeb9a577bf7c49f6af786cb7fbbad38d816c9a13))

## [1.7.1](https://github.com/eng618/obsidian-encrypted-folders/compare/1.7.0...1.7.1) (2026-09-09)


### Bug Fixes

* Resolve scorecard Review warnings ([2508142](https://github.com/eng618/obsidian-encrypted-folders/commit/2508142da9cc30965f17cd3a86be4bf258baed36))

## [1.7.0](https://github.com/eng618/obsidian-encrypted-folders/compare/1.6.0...1.7.0) (2026-08-28)


### Features

* Generate test dataset of files and update testing checklists ([b0182f6](https://github.com/eng618/obsidian-encrypted-folders/commit/b0182f632bfe54c4a8b0a10d5b305c081c6cbe4d))

## [1.6.0](https://github.com/eng618/obsidian-encrypted-folders/compare/1.5.0...1.6.0) (2026-08-05)


### Features

* Add obsidian-markdown skill with reference documentation and lockfile entry ([5240157](https://github.com/eng618/obsidian-encrypted-folders/commit/52401574c992570f63296eec0e363e94452d7d23))

## [1.5.0](https://github.com/eng618/obsidian-encrypted-folders/compare/1.4.0...1.5.0) (2026-05-24)


### Features

* Add prompt to reprocess and encrypt new plaintext files added to locked folders ([9ba7dfe](https://github.com/eng618/obsidian-encrypted-folders/commit/9ba7dfebb16ad785eae0e3d8899e0b75283e85ec))
* Add required confirmation input to RemovalModal before removing encryption from folders ([7488f33](https://github.com/eng618/obsidian-encrypted-folders/commit/7488f33e32d9d665401467b45e661c69961e5b6e))
* Processing enhancements ([#59](https://github.com/eng618/obsidian-encrypted-folders/issues/59)) ([99603e2](https://github.com/eng618/obsidian-encrypted-folders/commit/99603e2d8d59ff08b15c0f845f1e9ab3ca638766))

## [1.4.0](https://github.com/eng618/obsidian-encrypted-folders/compare/1.3.0...1.4.0) (2026-05-23)


### Features

* Automate versions.json updates via new workflow on release PRs and remove redundant logic from release.yml ([2511843](https://github.com/eng618/obsidian-encrypted-folders/commit/25118437b2b5108e4d2c34a09fa1a710445e0555))

## [1.3.0](https://github.com/eng618/obsidian-encrypted-folders/compare/1.2.0...1.3.0) (2026-05-23)


### Features

* Add visual lock/unlock indicators to folders in the file explorer and include supporting tests ([a68967b](https://github.com/eng618/obsidian-encrypted-folders/commit/a68967ba10a2f3ad5976cb3c1359782b51306f26))


### Bug Fixes

* Handle non-Error objects in removal failure notice to prevent runtime exceptions ([9b0bc19](https://github.com/eng618/obsidian-encrypted-folders/commit/9b0bc194f7a6e9ef8ffd4cd4867e3b8af1f150d4))

## [1.2.0](https://github.com/eng618/obsidian-encrypted-folders/compare/1.1.0...1.2.0) (2026-05-23)


### Features

* Add brute-force protection to password modal with configurable retry limits and exponential backoff ([af91e81](https://github.com/eng618/obsidian-encrypted-folders/commit/af91e81e39f830514449b5b7aded8fbf231248a6))
* Implement transactional folder encryption with automatic rollback on failure ([27cd9a7](https://github.com/eng618/obsidian-encrypted-folders/commit/27cd9a708fbc41ccc5d8169dea4eaaf8984ccc65))

## [1.1.0](https://github.com/eng618/obsidian-encrypted-folders/compare/1.0.0...1.1.0) (2026-03-10)


### Features

* Add folder context menu integration and enhance README content for encrypted folders ([1eae775](https://github.com/eng618/obsidian-encrypted-folders/commit/1eae7750d1e516a423646c3970bb64f76f1effb4))
* Add folder metadata migration and locking functionality ([e975e22](https://github.com/eng618/obsidian-encrypted-folders/commit/e975e2240b3f079c50b4e97ae533c47b3940d08b))
* Implement configurable auto-lock safeguards for unlocked folders ([fb4da49](https://github.com/eng618/obsidian-encrypted-folders/commit/fb4da498e70ff8debdaa1151be821162f824aed7))


### Bug Fixes

* Replace toArrayBuffer method with toBufferView for improved consistency ([bf9a326](https://github.com/eng618/obsidian-encrypted-folders/commit/bf9a3266486811b973078c50040b96c06a4fb6db))

## [1.0.0](https://github.com/eng618/obsidian-encrypted-folders/compare/0.0.1...1.0.0) (2026-03-07)


### Features

* Add "Buy Me A Coffee" links to README and a funding URL to manifest. ([4481c07](https://github.com/eng618/obsidian-encrypted-folders/commit/4481c0731ecba57de2c21d28a211ac67c1816e55))
* Add a `validate` script to `package.json` and a shell script to automate code quality checks including formatting, linting, type checking, building, and testing. ([8e6ef6d](https://github.com/eng618/obsidian-encrypted-folders/commit/8e6ef6d7cdcdd74a74c594fc94ed85510a614e5d))
* Add core services for file and folder encryption, password modal, settings tab, and a development plan. ([f49faa0](https://github.com/eng618/obsidian-encrypted-folders/commit/f49faa01fff5e3ad8e7d3e7ccce20846dbb82589))
* Add password visibility toggle to password fields in `PasswordModal` and `RemovalModal` via `UIUtils`. ([a7ceaf4](https://github.com/eng618/obsidian-encrypted-folders/commit/a7ceaf48d49f436a2508d0dd02384dfdd7ad31f4))
* Enhance folder encryption management with metadata migration and sync improvements ([534b4d4](https://github.com/eng618/obsidian-encrypted-folders/commit/534b4d48aaf782bc6ead7a2e1dd256ceb3e756db))
* Implement comprehensive testing, CI, detailed walkthrough, password strength validation, and folder lifecycle management. ([44fa77d](https://github.com/eng618/obsidian-encrypted-folders/commit/44fa77d60236e18e514cd7f7bdddacdb3d237b73))
* Implement functionality to permanently remove encryption from folders with a new confirmation modal. ([4981e05](https://github.com/eng618/obsidian-encrypted-folders/commit/4981e05b5496fa616ee487c460714fca053aac33))
* Implement master key wrapping, recovery key generation, and a dedicated recovery key modal. ([36209c5](https://github.com/eng618/obsidian-encrypted-folders/commit/36209c59f4350a4dfb3ca13d0c1ccaa85babc670))
* Implement secure file writing and recursive content encryption/decryption for encrypted folders. ([1023716](https://github.com/eng618/obsidian-encrypted-folders/commit/102371634fb7c501ce5afed8885a6dfa547faeb4))
* Introduce immediate folder locking, file shredding for encrypted files with a `.locked` extension, and enhanced encrypted folder detection. ([661f607](https://github.com/eng618/obsidian-encrypted-folders/commit/661f607f7e4ebb2f0443eb2ca0a9ddb5df1fdb47))
* Prevent nested encryption and introduce a dedicated modal for folder removal. ([c28dea6](https://github.com/eng618/obsidian-encrypted-folders/commit/c28dea66b95789dedd94d6265ba04cf6126c635a))
* Update project license from ISC-like to MIT and revise copyright information. ([34b78e1](https://github.com/eng618/obsidian-encrypted-folders/commit/34b78e1865ffdc982fd73ecde8374ade45628db8))


### Bug Fixes

* Show locked md when immediately locked on creation. ([6c80088](https://github.com/eng618/obsidian-encrypted-folders/commit/6c80088b36001f628c72d4f2d93542480bdd1578))
* Udpate yarn.lock ([b57c30f](https://github.com/eng618/obsidian-encrypted-folders/commit/b57c30fcb6cf64c137324c34f973a44188211770))
* Update plugin ID and enhance description for clarity ([432c7c3](https://github.com/eng618/obsidian-encrypted-folders/commit/432c7c392df7c24b07c9a4b4d88caf3f8826f775))

## 1.0.0 (2026-03-07)


### Features

* Add "Buy Me A Coffee" links to README and a funding URL to manifest. ([4481c07](https://github.com/eng618/obsidian-encrypted-folders/commit/4481c0731ecba57de2c21d28a211ac67c1816e55))
* Add a `validate` script to `package.json` and a shell script to automate code quality checks including formatting, linting, type checking, building, and testing. ([8e6ef6d](https://github.com/eng618/obsidian-encrypted-folders/commit/8e6ef6d7cdcdd74a74c594fc94ed85510a614e5d))
* Add core services for file and folder encryption, password modal, settings tab, and a development plan. ([f49faa0](https://github.com/eng618/obsidian-encrypted-folders/commit/f49faa01fff5e3ad8e7d3e7ccce20846dbb82589))
* Add password visibility toggle to password fields in `PasswordModal` and `RemovalModal` via `UIUtils`. ([a7ceaf4](https://github.com/eng618/obsidian-encrypted-folders/commit/a7ceaf48d49f436a2508d0dd02384dfdd7ad31f4))
* Enhance folder encryption management with metadata migration and sync improvements ([534b4d4](https://github.com/eng618/obsidian-encrypted-folders/commit/534b4d48aaf782bc6ead7a2e1dd256ceb3e756db))
* Implement comprehensive testing, CI, detailed walkthrough, password strength validation, and folder lifecycle management. ([44fa77d](https://github.com/eng618/obsidian-encrypted-folders/commit/44fa77d60236e18e514cd7f7bdddacdb3d237b73))
* Implement functionality to permanently remove encryption from folders with a new confirmation modal. ([4981e05](https://github.com/eng618/obsidian-encrypted-folders/commit/4981e05b5496fa616ee487c460714fca053aac33))
* Implement master key wrapping, recovery key generation, and a dedicated recovery key modal. ([36209c5](https://github.com/eng618/obsidian-encrypted-folders/commit/36209c59f4350a4dfb3ca13d0c1ccaa85babc670))
* Implement secure file writing and recursive content encryption/decryption for encrypted folders. ([1023716](https://github.com/eng618/obsidian-encrypted-folders/commit/102371634fb7c501ce5afed8885a6dfa547faeb4))
* Introduce immediate folder locking, file shredding for encrypted files with a `.locked` extension, and enhanced encrypted folder detection. ([661f607](https://github.com/eng618/obsidian-encrypted-folders/commit/661f607f7e4ebb2f0443eb2ca0a9ddb5df1fdb47))
* Prevent nested encryption and introduce a dedicated modal for folder removal. ([c28dea6](https://github.com/eng618/obsidian-encrypted-folders/commit/c28dea66b95789dedd94d6265ba04cf6126c635a))
* Update project license from ISC-like to MIT and revise copyright information. ([34b78e1](https://github.com/eng618/obsidian-encrypted-folders/commit/34b78e1865ffdc982fd73ecde8374ade45628db8))


### Bug Fixes

* Show locked md when immediately locked on creation. ([6c80088](https://github.com/eng618/obsidian-encrypted-folders/commit/6c80088b36001f628c72d4f2d93542480bdd1578))
* Udpate yarn.lock ([b57c30f](https://github.com/eng618/obsidian-encrypted-folders/commit/b57c30fcb6cf64c137324c34f973a44188211770))
* Update plugin ID and enhance description for clarity ([432c7c3](https://github.com/eng618/obsidian-encrypted-folders/commit/432c7c392df7c24b07c9a4b4d88caf3f8826f775))

## Changelog
