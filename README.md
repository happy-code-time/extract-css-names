# 🔍 `@hctlabs/extract-css-names` (v2.0.0)

[![License: MIT](https://img.shields.io/badge/License-MIT-00f5d4.svg)](https://opensource.org/licenses/MIT)
[![Author: hctlabs](https://img.shields.io/badge/Author-hctlabs-38bdf8.svg)](https://github.com/happy-code-time)

High-performance CSS, SCSS, Tailwind CSS, and Bootstrap class and ID extractor with path-scoped prefixing, escaped selector unescaping (`.hover\:bg-\[\#1AD5B0\]\/40:hover`), and multi-algorithm deterministic hashing (`fnv1a_base62`, `xxh3_base62`, `sha256_base62`, `short_seq`).

---

## 🚀 Usage

```js
import { ExtractCssNames } from "@hctlabs/extract-css-names";

const extracted = await new ExtractCssNames({
  path: "public/css/app.css",
  data: cssString,
  ignore: ["swiper-*", "js-*"],
  algorithm: "fnv1a_base62",
  globalPrefix: "x",
});
```
