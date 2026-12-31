# Changelog

## [0.5.2](https://github.com/NerdIT-Tech/software-factory/compare/v0.5.1...v0.5.2) (2026-12-31)


### Features

* **cli:** name skipped Waiting issues in the job summary ([#378](https://github.com/NerdIT-Tech/software-factory/issues/378)) ([904da7b](https://github.com/NerdIT-Tech/software-factory/commit/904da7bff9bd54f751d555ffc28d50b8e1379576))

## [0.5.1](https://github.com/NerdIT-Tech/software-factory/compare/v0.5.0...v0.5.1) (2026-12-27)


### Features

* **address:** export comments/user facing strings into a file (address) ([#347](https://github.com/NerdIT-Tech/software-factory/issues/347)) ([136b75a](https://github.com/NerdIT-Tech/software-factory/commit/136b75a796ee9de5f996b28a1cf1ca53c58878ad))
* **cli:** add a `wake` command that restarts Parked issues ([#350](https://github.com/NerdIT-Tech/software-factory/issues/350)) ([818c605](https://github.com/NerdIT-Tech/software-factory/commit/818c60571966cea266de2b19f8a44c4bb39df3b8))
* **cli:** let the implement gate accept closed and schedule events ([#344](https://github.com/NerdIT-Tech/software-factory/issues/344)) ([97b9cd6](https://github.com/NerdIT-Tech/software-factory/commit/97b9cd6af6ec73e3587a0fa6abfad6fb9f372320))
* **review:** export comments/user facing strings into a file (review) ([#349](https://github.com/NerdIT-Tech/software-factory/issues/349)) ([df503dc](https://github.com/NerdIT-Tech/software-factory/commit/df503dc6b2a11dc8174f819e47cf521e67346466))
* **spec:** export comments/user facing strings into a file ([#342](https://github.com/NerdIT-Tech/software-factory/issues/342)) ([b497047](https://github.com/NerdIT-Tech/software-factory/commit/b49704787cca9dd96b1ed4d99aa84b74f3cad987))

## [0.5.0](https://github.com/NerdIT-Tech/software-factory/compare/v0.4.10...v0.5.0) (2026-12-27)


### ⚠ BREAKING CHANGES

* **cli:** `testing.ts` exports only the Test support. In the tests of your Repository config, stop using any member of `FakeHost` that its type no longer has, such as the `fail*` switches. Issue and pull request records are read-only, except a pull request's `checks`: pass `author` to `addPr` instead of assigning it. `addIssue` no longer takes `comments`, `state`, or `closeReason`. `addPr` no longer takes `labels`, `draft`, or `headRepository`. `commit` no longer takes an author. `runReview` and `runImplement` no longer take options. Replace raw scripted replies with `specifierReply`, `implementerReply`, `reviewerReply`, and `addresserReply`, because the raw formats can change in any release.

### Features

* **cli:** add the implement:settle command ([#322](https://github.com/NerdIT-Tech/software-factory/issues/322)) ([71516a7](https://github.com/NerdIT-Tech/software-factory/commit/71516a794351354d32c48a360e834c243bc61a1b))
* **cli:** publish only the Test support from testing.ts ([#315](https://github.com/NerdIT-Tech/software-factory/issues/315)) ([df87655](https://github.com/NerdIT-Tech/software-factory/commit/df8765531f10e5d0711264124b758ad5480f5ef4))
* **spec:** park an issue when the specifier hits a usage limit ([#318](https://github.com/NerdIT-Tech/software-factory/issues/318)) ([dd00f47](https://github.com/NerdIT-Tech/software-factory/commit/dd00f471ac6a9bad02e3a1daba3d9c3bab5d9113))


### Bug Fixes

* **shared:** recognize every usage-limit message of CLI 2.1.337 ([#320](https://github.com/NerdIT-Tech/software-factory/issues/320)) ([fa63e3b](https://github.com/NerdIT-Tech/software-factory/commit/fa63e3b6430209cd877f4562f5e1ab2ed425a56e))

## [0.4.10](https://github.com/NerdIT-Tech/software-factory/compare/v0.4.9...v0.4.10) (2026-12-27)


### Bug Fixes

* **deps:** build the specifier's scope rules from the area table ([#314](https://github.com/NerdIT-Tech/software-factory/issues/314)) ([5f66ee9](https://github.com/NerdIT-Tech/software-factory/commit/5f66ee93ed553042467628683c608c36a218e3bc))

## [0.4.9](https://github.com/NerdIT-Tech/software-factory/compare/v0.4.8...v0.4.9) (2026-12-27)


### Bug Fixes

* **shared:** keep multi-byte text intact in command output ([#311](https://github.com/NerdIT-Tech/software-factory/issues/311)) ([9858763](https://github.com/NerdIT-Tech/software-factory/commit/9858763181bb112d1498c41f87a2101c089d9e57))

## [0.4.8](https://github.com/NerdIT-Tech/software-factory/compare/v0.4.7...v0.4.8) (2026-12-27)


### Features

* **shared:** make the door rule cover the whole published surface ([#307](https://github.com/NerdIT-Tech/software-factory/issues/307)) ([3ea229c](https://github.com/NerdIT-Tech/software-factory/commit/3ea229c3e12d9bfcf21bbbaed45e3e7e60f60d42))


### Bug Fixes

* **deps:** keep pull request files out of the door check's dependencies ([#310](https://github.com/NerdIT-Tech/software-factory/issues/310)) ([a46edb0](https://github.com/NerdIT-Tech/software-factory/commit/a46edb038611861afc72ea14d5fe278141d6721c))
* **spec:** keep a person's edit when the spec stage ends during a specifier run ([#308](https://github.com/NerdIT-Tech/software-factory/issues/308)) ([41d55f6](https://github.com/NerdIT-Tech/software-factory/commit/41d55f64f63865dd0107d83a55a62a7e0711a87d))

## [0.4.7](https://github.com/NerdIT-Tech/software-factory/compare/v0.4.6...v0.4.7) (2026-12-27)


### Bug Fixes

* **deps:** treat a Skill change as a change to the published surface ([#304](https://github.com/NerdIT-Tech/software-factory/issues/304)) ([68fb874](https://github.com/NerdIT-Tech/software-factory/commit/68fb87464c92017c8acbba110af817078099dd5a))
* **spec:** make spec:blocked safe to run again ([#306](https://github.com/NerdIT-Tech/software-factory/issues/306)) ([edec06d](https://github.com/NerdIT-Tech/software-factory/commit/edec06dbc32b803ad0b7ec718f5eb06e2ebd0de5))

## [0.4.6](https://github.com/NerdIT-Tech/software-factory/compare/v0.4.5...v0.4.6) (2026-12-27)


### Features

* **implement:** park an issue when the implementer hits a usage limit ([#297](https://github.com/NerdIT-Tech/software-factory/issues/297)) ([1947131](https://github.com/NerdIT-Tech/software-factory/commit/1947131ef709a3f3757bf6183b9bec7dd9d29d63))


### Bug Fixes

* **address:** comment on every run that stops before the push ([#298](https://github.com/NerdIT-Tech/software-factory/issues/298)) ([5b2d5fd](https://github.com/NerdIT-Tech/software-factory/commit/5b2d5fd21eb248eaf631933b6ba7835584506667))

## [0.4.5](https://github.com/NerdIT-Tech/software-factory/compare/v0.4.4...v0.4.5) (2026-12-26)


### Features

* **review:** add `applyHumanReview` to read live labels before it adds the label ([#294](https://github.com/NerdIT-Tech/software-factory/issues/294)) ([8318d22](https://github.com/NerdIT-Tech/software-factory/commit/8318d2214ec4e5b996d34bfe6f2379cd5d7d9bf2))


### Bug Fixes

* **address:** read live labels and head in `address:publish` before the push ([#295](https://github.com/NerdIT-Tech/software-factory/issues/295)) ([d470cd0](https://github.com/NerdIT-Tech/software-factory/commit/d470cd03f663f67ab9aad01f7b52d3240e3cf4ad))
* **review:** read live labels and rerun safely in `review:publish` ([#291](https://github.com/NerdIT-Tech/software-factory/issues/291)) ([b03a840](https://github.com/NerdIT-Tech/software-factory/commit/b03a840f58c870c6fa67bafdd5d92bfb41738fe3))

## [0.4.4](https://github.com/NerdIT-Tech/software-factory/compare/v0.4.3...v0.4.4) (2026-12-25)


### Bug Fixes

* **implement:** refuse a Spec that changed after a person queued it ([#290](https://github.com/NerdIT-Tech/software-factory/issues/290)) ([657776a](https://github.com/NerdIT-Tech/software-factory/commit/657776ac175cc39d9117d30cfbe4a6d6f2576b57))
* **review:** keep a person's comment out of the reviewer's Spec ([#287](https://github.com/NerdIT-Tech/software-factory/issues/287)) ([cb9ded3](https://github.com/NerdIT-Tech/software-factory/commit/cb9ded37a868ebfbe577534dc093f5ecaba4642c))

## [0.4.3](https://github.com/NerdIT-Tech/software-factory/compare/v0.4.2...v0.4.3) (2026-12-25)


### Bug Fixes

* **shared:** keep a person's comment out of the implementer's context ([#285](https://github.com/NerdIT-Tech/software-factory/issues/285)) ([101844a](https://github.com/NerdIT-Tech/software-factory/commit/101844a5a5edd477d91da2412f01a6e3f30b1d67))

## [0.4.2](https://github.com/NerdIT-Tech/software-factory/compare/v0.4.1...v0.4.2) (2026-12-25)


### Features

* **implement:** close settled Parents and give a Story its Parent's context (implement) ([#167](https://github.com/NerdIT-Tech/software-factory/issues/167)) ([bae9c0e](https://github.com/NerdIT-Tech/software-factory/commit/bae9c0ee77c7525f3b08baecc7f2ffb41868fa05))


### Bug Fixes

* **implement:** build the issue context in the claim job ([#280](https://github.com/NerdIT-Tech/software-factory/issues/280)) ([9a0fc44](https://github.com/NerdIT-Tech/software-factory/commit/9a0fc44878758bd98630a98bf82231e3e6d3850e))
* **review:** stop an issue body from closing its data frame ([#281](https://github.com/NerdIT-Tech/software-factory/issues/281)) ([bd0e98c](https://github.com/NerdIT-Tech/software-factory/commit/bd0e98c04fe9ee4e607b37d95651945ae1d3e783))

## [0.4.1](https://github.com/NerdIT-Tech/software-factory/compare/v0.4.0...v0.4.1) (2026-12-25)


### Bug Fixes

* **closeout:** record the shadow comparison on every closed pull request ([#268](https://github.com/NerdIT-Tech/software-factory/issues/268)) ([b7115ba](https://github.com/NerdIT-Tech/software-factory/commit/b7115ba412aef327c6275a62ac172d9dceaf85bf))

## [0.4.0](https://github.com/NerdIT-Tech/software-factory/compare/v0.3.0...v0.4.0) (2026-12-25)


### ⚠ BREAKING CHANGES

* the package requires Node ^22.13.0 || >=24. Node 20 is no longer supported.

### Features

* **cli:** add a trust entry to the Repository config ([#188](https://github.com/NerdIT-Tech/software-factory/issues/188)) ([6d417a2](https://github.com/NerdIT-Tech/software-factory/commit/6d417a2e75c0e26571de58e2939049e6b84e456e))
* **cli:** compare the shadow verdict in the closeout job ([#195](https://github.com/NerdIT-Tech/software-factory/issues/195)) ([f6e0d92](https://github.com/NerdIT-Tech/software-factory/commit/f6e0d925951751529c728b1aa74421a118323aa9))
* **closeout:** compare the shadow verdict with the person's decision in closeout ([#193](https://github.com/NerdIT-Tech/software-factory/issues/193)) ([7013774](https://github.com/NerdIT-Tech/software-factory/commit/7013774a0397c9c57b0d5bac62bb3069bae0b2f4))
* **closeout:** record the pull request, merge time, and Evidence, and read the records ([#198](https://github.com/NerdIT-Tech/software-factory/issues/198)) ([0f2024b](https://github.com/NerdIT-Tech/software-factory/commit/0f2024bb3d5053065873b69653936f119317f4de))
* **deps:** make the Spec for a state-changing command list its failure windows ([#164](https://github.com/NerdIT-Tech/software-factory/issues/164)) ([9ef7f1b](https://github.com/NerdIT-Tech/software-factory/commit/9ef7f1bb604604514ae2595c7bcb930ad96cc594))
* **implement:** report a run that skips its required Skills (R-FACTORY-006) ([#139](https://github.com/NerdIT-Tech/software-factory/issues/139)) ([6c36505](https://github.com/NerdIT-Tech/software-factory/commit/6c365054ab1c69d9b473c7574dc716c2bc35fe6f))
* **review:** record a shadow verdict on every pull request ([#190](https://github.com/NerdIT-Tech/software-factory/issues/190)) ([5b45aee](https://github.com/NerdIT-Tech/software-factory/commit/5b45aee28cf1e93099e41a34b6963e4948bfa58e))
* **shared:** check each pinned Skill against a stored content hash ([#244](https://github.com/NerdIT-Tech/software-factory/issues/244)) ([08390e2](https://github.com/NerdIT-Tech/software-factory/commit/08390e2be1e4eb84eb0dae41a6417439722bf2e6))
* **shared:** test every GitHub call of the real host against a stub `gh`: Test pagination and GitH… ([#235](https://github.com/NerdIT-Tech/software-factory/issues/235)) ([979e85c](https://github.com/NerdIT-Tech/software-factory/commit/979e85cb57246fde45f8bff7db5837a1cf96f4e7))
* **skills:** add the ts-* TypeScript Skills ([#154](https://github.com/NerdIT-Tech/software-factory/issues/154)) ([a37d1c0](https://github.com/NerdIT-Tech/software-factory/commit/a37d1c0225cf333d979241d29055a438ade8a2e2))
* **skills:** have the reviewer judge a pull request's title and body ([#168](https://github.com/NerdIT-Tech/software-factory/issues/168)) ([c2bb467](https://github.com/NerdIT-Tech/software-factory/commit/c2bb4678af9bf40b0b408d4ac9a62ad8bfc753de))


### Bug Fixes

* **implement:** leave no empty Notes heading above notes that start with a heading ([#140](https://github.com/NerdIT-Tech/software-factory/issues/140)) ([ec5c773](https://github.com/NerdIT-Tech/software-factory/commit/ec5c773496436abaaea577a6480e309a53b298d1))
* **implement:** read a signal only where the agent emits it ([#241](https://github.com/NerdIT-Tech/software-factory/issues/241)) ([0ae845d](https://github.com/NerdIT-Tech/software-factory/commit/0ae845d5bebb2c764896aefa867d1513d9844139))
* **setup:** protect every path below a protected directory ([#248](https://github.com/NerdIT-Tech/software-factory/issues/248)) ([dda0311](https://github.com/NerdIT-Tech/software-factory/commit/dda03111c4078d1b062e7702f5e4af5ca98dc260))
* **shared:** collapse the shadow marker comments after posting them ([#196](https://github.com/NerdIT-Tech/software-factory/issues/196)) ([233c3b0](https://github.com/NerdIT-Tech/software-factory/commit/233c3b0e2225ea1531cc05224d0e8126f3caaf33))
* **shared:** read paths from git with NUL separators ([#228](https://github.com/NerdIT-Tech/software-factory/issues/228)) ([1aee965](https://github.com/NerdIT-Tech/software-factory/commit/1aee965cd29d3e7cb63bbb312639456edb331139))
* **spec:** keep one current scope suffix in a split Spec's title ([#130](https://github.com/NerdIT-Tech/software-factory/issues/130)) ([28fb648](https://github.com/NerdIT-Tech/software-factory/commit/28fb6481947538c4238f387ef0c4a3d298ed47e4))
* **spec:** set a pull request's commit type from the change, and check it in CI ([#153](https://github.com/NerdIT-Tech/software-factory/issues/153)) ([cc2246d](https://github.com/NerdIT-Tech/software-factory/commit/cc2246d1157e670ce03c2220138e87073552d019))


### Build System

* run every quality gate in CI and require Node 22.13 ([#267](https://github.com/NerdIT-Tech/software-factory/issues/267)) ([e809ce8](https://github.com/NerdIT-Tech/software-factory/commit/e809ce8d107221f4138e3ef8fd140e41c9639940))

## [0.3.0](https://github.com/NerdIT-Tech/software-factory/compare/v0.2.0...v0.3.0) (2026-12-14)


### ⚠ BREAKING CHANGES

* **implement:** a queued issue with a person's blocked-by link now waits or goes to Blocked instead of being claimed. A Blocker that the token can't read, such as one in another repository, counts as broken.

### Features

* **implement:** carry the Parent in each Waiting issue ([#128](https://github.com/NerdIT-Tech/software-factory/issues/128)) ([41f5d8c](https://github.com/NerdIT-Tech/software-factory/commit/41f5d8cd5836d75ef87fdf1de82642cdbfebb282))
* **implement:** skip Waiting issues and refuse Broken dependencies at claim ([#124](https://github.com/NerdIT-Tech/software-factory/issues/124)) ([9f0cd5c](https://github.com/NerdIT-Tech/software-factory/commit/9f0cd5c30f180fc1ad862c30e63864b0b420cdaf))
* **prompts:** make the addresser a Role contract that loads tdd and writing-standard (R-FACTORY-006) ([#106](https://github.com/NerdIT-Tech/software-factory/issues/106)) ([d520748](https://github.com/NerdIT-Tech/software-factory/commit/d520748000e0ebfdcbdc167221bb8dd46420d9ca))
* **prompts:** make the implementer a Role contract that loads tdd and writing-standard (R-FACTORY-006) ([#105](https://github.com/NerdIT-Tech/software-factory/issues/105)) ([cc505fd](https://github.com/NerdIT-Tech/software-factory/commit/cc505fd5b1c21b3f08a258d44259b27bce8e0bb8))
* **prompts:** make the reviewer a Role contract that loads review-change (R-FACTORY-006) ([#107](https://github.com/NerdIT-Tech/software-factory/issues/107)) ([325ece3](https://github.com/NerdIT-Tech/software-factory/commit/325ece3188989525e55dee0e6bee5803ca7b5b6f))
* **prompts:** make the specifier a Role contract that loads write-spec (R-FACTORY-006) ([#108](https://github.com/NerdIT-Tech/software-factory/issues/108)) ([04e0c50](https://github.com/NerdIT-Tech/software-factory/commit/04e0c507eb92546f74ac07470e732ad05a7a5e94))
* **prompts:** split a Spec into Stories (spec) (prompts) ([#120](https://github.com/NerdIT-Tech/software-factory/issues/120)) ([dc9a132](https://github.com/NerdIT-Tech/software-factory/commit/dc9a132a9b4a3ab92f22b43097299846ee658aeb))
* **shared:** give a run only the Skills that its Role contract names (R-FACTORY-006) ([#104](https://github.com/NerdIT-Tech/software-factory/issues/104)) ([fca8db4](https://github.com/NerdIT-Tech/software-factory/commit/fca8db404433cb29fbf72e96fa0b76a7f0fb30f5))
* **shared:** publish a summary of each agent run (R-FACTORY-006) ([#114](https://github.com/NerdIT-Tech/software-factory/issues/114)) ([97cd6e2](https://github.com/NerdIT-Tech/software-factory/commit/97cd6e26780014185229fb86aace9ce2e641bdc9))
* **shared:** read issue relationships ([#75](https://github.com/NerdIT-Tech/software-factory/issues/75)) ([956cb40](https://github.com/NerdIT-Tech/software-factory/commit/956cb400984dad3a8bacee86c331361b60e3ea6e))
* **spec:** split a Spec into Stories (spec) ([#118](https://github.com/NerdIT-Tech/software-factory/issues/118)) ([feed2cb](https://github.com/NerdIT-Tech/software-factory/commit/feed2cbf40ee70dac3e074312fe0e283128b86e3))
* **spec:** write split and declared Blocker links ([#100](https://github.com/NerdIT-Tech/software-factory/issues/100)) ([c48aea9](https://github.com/NerdIT-Tech/software-factory/commit/c48aea9653e0623c15e770da3c66026577599122))


### Bug Fixes

* **review:** the review summary can contradict the door the review applies ([#113](https://github.com/NerdIT-Tech/software-factory/issues/113)) ([07d90e9](https://github.com/NerdIT-Tech/software-factory/commit/07d90e901287691b83045cb3e32d7bdd08b7612a))
* **shared:** find the run's transcript when the runner doesn't copy it ([#122](https://github.com/NerdIT-Tech/software-factory/issues/122)) ([fdefd82](https://github.com/NerdIT-Tech/software-factory/commit/fdefd82abac358d704cb73bf12d5ef09cc04c175))
* **spec:** let a Spec quote the &lt;spec&gt; tag in Markdown code ([#115](https://github.com/NerdIT-Tech/software-factory/issues/115)) ([6668889](https://github.com/NerdIT-Tech/software-factory/commit/6668889ba99be55eef192eb12bab5654955f7386))

## [0.2.0](https://github.com/NerdIT-Tech/software-factory/compare/v0.1.0...v0.2.0) (2026-12-14)


### ⚠ BREAKING CHANGES

* **shared:** `commitTypes` and `spec.templates` match Issue type names, such as `Bug`, instead of labels, such as `bug`. Set Issue types on open issues and rewrite both rules before you upgrade. `Issue` carries `issueType`, and `host.issues.create` accepts it.

### Features

* **ci:** add a development container ([b99163f](https://github.com/NerdIT-Tech/software-factory/commit/b99163f2f100cbccd5159de91f5a03f6def5068e))
* **cli:** declare each job's interface once in a Job manifest ([#8](https://github.com/NerdIT-Tech/software-factory/issues/8)) ([9456860](https://github.com/NerdIT-Tech/software-factory/commit/9456860ebf450c2fe4cbf99a808036f7be2ca523))
* **shared:** classify issues by GitHub Issue type instead of labels ([#60](https://github.com/NerdIT-Tech/software-factory/issues/60)) ([618561b](https://github.com/NerdIT-Tech/software-factory/commit/618561bb167bfade32cad81496326341fe1c647d))
* **shared:** define the scope label and create it on demand ([#39](https://github.com/NerdIT-Tech/software-factory/issues/39)) ([8c0cd12](https://github.com/NerdIT-Tech/software-factory/commit/8c0cd1297978dcb004a4113d62dc709d633b7011))
* **shared:** enforce the workflow rule: models only where thinking is needed (R-FACTORY-003) ([#23](https://github.com/NerdIT-Tech/software-factory/issues/23)) ([3a50ca3](https://github.com/NerdIT-Tech/software-factory/commit/3a50ca3b7f85b2c8812d7cd7821599786bfc812e))
* **spec:** break factory into stage and step ([#59](https://github.com/NerdIT-Tech/software-factory/issues/59)) ([03212fe](https://github.com/NerdIT-Tech/software-factory/commit/03212fe82dc44348a38c8fec2811a36faf6f4dcb))
* **spec:** scope labels (spec) ([#41](https://github.com/NerdIT-Tech/software-factory/issues/41)) ([0cbad5d](https://github.com/NerdIT-Tech/software-factory/commit/0cbad5d04cdd8ce615d7dfa402aab5479b45f27f))
* **spec:** scope the check to changed paths and give shared a hub rank ([#29](https://github.com/NerdIT-Tech/software-factory/issues/29)) ([5f07c3a](https://github.com/NerdIT-Tech/software-factory/commit/5f07c3ad383e00ab470c34a9b0793dbc580fcdea))


### Bug Fixes

* **cli:** address review findings on the Job manifest and loosen prScope ([#15](https://github.com/NerdIT-Tech/software-factory/issues/15)) ([455cdc0](https://github.com/NerdIT-Tech/software-factory/commit/455cdc0899820c8377acee9403e35ed7df348df9))
