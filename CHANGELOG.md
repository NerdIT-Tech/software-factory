# Changelog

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
