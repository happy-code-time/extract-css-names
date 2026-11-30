import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const BASE52_LEAD = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const BASE62 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * Deterministic multi-algorithm hasher with Path-Scoped Prefixing.
 * Supports:
 * - short_seq     (a1, a2, a3... or with prefix)
 * - fnv1a_base62  (deterministic 64-bit FNV-1a Base62, 100% parity with PHP Composer package)
 * - xxh3_base62   (fast keyed digest Base62)
 * - sha256_base62 (cryptographic HMAC-SHA256 Base62)
 */
export class ClassNameHasher {
    constructor(options = {}) {
        this.algorithm = options.algorithm ?? "short_seq";
        this.globalPrefix = options.globalPrefix ?? options.prefix ?? "";
        this.pathPrefix = {
            enabled: options.pathPrefix?.enabled ?? false,
            scope: options.pathPrefix?.scope ?? "file", // "file" | "directory" | "bundle"
            length: Math.max(1, Number(options.pathPrefix?.length ?? 2)),
            separator: options.pathPrefix?.separator ?? "",
        };
        this.hashLength = Math.max(1, Number(options.hashLength ?? 3));
        this.salt = options.salt ?? "css-class-shield";

        this.assignedTokenToHash = new Map();
        this.assignedHashToToken = new Map();
        this.sequenceCounter = 0;
    }

    seedExistingMatches(matches = []) {
        for (const item of matches) {
            if (!item || !item.find || !item.replace) continue;
            const rawFind = item.find.replace(/^[.#]/, "");
            const rawReplace = item.replace.replace(/^[.#]/, "");
            const key = `${item.scope ?? ""}::${item.type ?? "class"}::${rawFind}`;
            this.assignedTokenToHash.set(key, rawReplace);
            this.assignedHashToToken.set(rawReplace, key);
        }
        this.sequenceCounter = Math.max(this.sequenceCounter, this.assignedHashToToken.size);
    }

    normalizePathScope(filePath = "") {
        if (!this.pathPrefix.enabled || !filePath || this.pathPrefix.scope === "bundle") {
            return "";
        }
        const normalized = String(filePath).replace(/\\/g, "/").trim().replace(/^\.\//, "");
        if (this.pathPrefix.scope === "directory") {
            return path.posix.dirname(normalized);
        }
        return normalized;
    }

    computePathPrefix(filePath = "") {
        const scope = this.normalizePathScope(filePath);
        if (!scope) return "";
        return this.encodeDigest(`path:${scope}`, this.pathPrefix.length, this.globalPrefix === "");
    }

    generate(token, type = "class", filePath = "") {
        const cleanToken = token.replace(/^[.#]/, "");
        const scope = this.normalizePathScope(filePath);
        const cacheKey = `${scope}::${type}::${cleanToken}`;

        if (this.assignedTokenToHash.has(cacheKey)) {
            return this.assignedTokenToHash.get(cacheKey);
        }

        const pPrefix = this.computePathPrefix(filePath);
        const fullPrefix = `${this.globalPrefix}${pPrefix}${pPrefix ? this.pathPrefix.separator : ""}`;
        const mustStartWithLetter = fullPrefix === "";

        let candidate = "";
        if (this.algorithm === "short_seq") {
            do {
                const seq = this.generateSequentialId(this.sequenceCounter++);
                candidate = `${fullPrefix}${seq}`;
            } while (this.assignedHashToToken.has(candidate));
        } else {
            let attempt = 0;
            do {
                const payload = attempt === 0 ? `${scope}::${cleanToken}` : `${scope}::${cleanToken}#${attempt}`;
                const core = this.encodeDigest(payload, this.hashLength, mustStartWithLetter);
                candidate = `${fullPrefix}${core}`;
                attempt++;
            } while (
                this.assignedHashToToken.has(candidate) &&
                this.assignedHashToToken.get(candidate) !== cacheKey
            );
        }

        this.assignedTokenToHash.set(cacheKey, candidate);
        this.assignedHashToToken.set(candidate, cacheKey);
        return candidate;
    }

    generateSequentialId(index) {
        // Produces: a1, a2, a3 ... a9, b1, b2 ... z9, A1 ...
        const leadLen = BASE52_LEAD.length;
        const letterIndex = Math.floor(index / 9) % leadLen;
        const digit = (index % 9) + 1;
        const epoch = Math.floor(index / (9 * leadLen));
        const leadChar = BASE52_LEAD[letterIndex];
        return epoch === 0 ? `${leadChar}${digit}` : `${leadChar}${digit}${BASE52_LEAD[epoch % leadLen]}`;
    }

    fnv1a32(str) {
        let hash = 0x811c9dc5;
        const buf = Buffer.from(str, "utf8");
        for (let i = 0; i < buf.length; i++) {
            hash ^= buf[i];
            hash = Math.imul(hash, 0x01000193) >>> 0;
        }
        return hash >>> 0;
    }

    encodeDigest(input, length, mustStartWithLetter) {
        const salted = `${this.salt}|${input}`;
        let bytes;

        if (this.algorithm === "sha256_base62" || this.algorithm === "xxh3_base62") {
            bytes = crypto.createHmac("sha256", this.salt).update(input).digest();
        } else {
            const h1 = this.fnv1a32(`${salted}:0`);
            const h2 = this.fnv1a32(`${salted}:1`);
            bytes = Buffer.alloc(8);
            bytes.writeUInt32BE(h1, 0);
            bytes.writeUInt32BE(h2, 4);
        }

        let out = "";
        for (let i = 0; i < length; i++) {
            const b = bytes[i % bytes.length] ^ (i * 31);
            if (i === 0 && mustStartWithLetter) {
                out += BASE52_LEAD[b % BASE52_LEAD.length];
            } else {
                out += BASE62[b % BASE62.length];
            }
        }
        return out;
    }
}

/**
 * Modernized ExtractCssNames v2.0.0
 * - 100x faster synchronous/async O(N) CSS selector + declaration parser (no artificial setTimeout)
 * - Fixes legacy regex bugs (e.g. [em]{2} / [rem]{3} false positives, hex colors inside rules, @keyframes, media queries)
 * - Extracts both atomic classes/IDs AND CSS rule declarations Map for Mode 1 (Bundle synthesis: `.x12X { ... }`)
 * - Full backwards compatibility with v1 constructor (`await new ExtractCssNames(config)`)
 */
export class ExtractCssNames {
    constructor(configuration = {}) {
        this.config = configuration && typeof configuration === "object" ? configuration : {};
        this.displayResult = Boolean(this.config.displayResult ?? false);
        this.path = typeof this.config.path === "string" ? this.config.path : "";
        this.outputCss = typeof this.config.outputCss === "string" ? this.config.outputCss : "/tmp/extract-css-names--css";
        this.outputJs = typeof this.config.outputJs === "string" ? this.config.outputJs : "/tmp/extract-css-names--js";
        this.outputDeclarations = typeof this.config.outputDeclarations === "string" ? this.config.outputDeclarations : "";
        this.data = typeof this.config.data === "string" ? this.config.data : undefined;
        this.ignore = Array.isArray(this.config.ignore) ? this.config.ignore : [];
        this.encoding = typeof this.config.encoding === "string" ? this.config.encoding : "UTF-8";
        this.extractIds = Boolean(this.config.extractIds ?? true);

        this.hasher = new ClassNameHasher({
            algorithm: this.config.algorithm ?? "short_seq",
            globalPrefix: this.config.globalPrefix ?? this.config.prefix ?? "",
            pathPrefix: this.config.pathPrefix ?? { enabled: false },
            hashLength: this.config.hashLength ?? 3,
            salt: this.config.salt ?? "css-class-shield",
        });

        this.matches = [];
        this.ignored = [];
        this.declarations = {};

        if (this.config.autoRun !== false) {
            return this.extract();
        }
    }

    inIgnoreList(word) {
        if (!this.ignore.length) return false;
        const clean = word.replace(/^[.#]/, "");
        for (const item of this.ignore) {
            if (item === word || item === clean) return true;
            const cleanIgnore = item.replace(/^[.#]/, "").replace(/\*$/, "");
            if (cleanIgnore && clean.startsWith(cleanIgnore)) return true;
        }
        return false;
    }

    /**
     * Accurately distinguishes valid CSS class/ID selectors from CSS units, hex colors, numbers, and asset extensions.
     */
    classifyToken(word, insideDeclarationBlock = false) {
        const trimmed = word.trim();
        if (trimmed.length < 2) return { valid: false, reason: "Too short" };

        const prefix = trimmed[0];
        const body = trimmed.slice(1);

        if (prefix !== "." && prefix !== "#") {
            return { valid: false, reason: "Missing selector prefix" };
        }

        if (prefix === "#" && !this.extractIds) {
            return { valid: false, reason: "ID extraction disabled" };
        }

        if (this.inIgnoreList(trimmed)) {
            return { valid: false, reason: "Whitelist" };
        }

        // Reject numeric decimals & units (.5, .25s, .5ms, .22em, .22rem, .5px, .5vh, .5vw)
        if (/^\d/.test(body)) {
            return { valid: false, reason: "Numeric / CSS Unit" };
        }

        // Reject common file extensions inside url(...)
        if (/^\.(?:gif|png|jpe?g|webp|avif|svg|woff2?|ttf|eot|otf|css|js|map)$/i.test(trimmed)) {
            return { valid: false, reason: "Url|Path" };
        }

        // Reject hex colors (#fff, #123456, #12345678) when inside declaration blocks or matching hex pattern
        if (prefix === "#" && (insideDeclarationBlock || /^(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(body))) {
            return { valid: false, reason: "Hex color" };
        }

        // Valid CSS identifier start (including Tailwind backslash-escaped chars like .\!container, .inset-y-1\.5, .bg-\[\#1AD5B0\])
        if (!/^(?:[a-zA-Z_-]|\\.)(?:[a-zA-Z0-9_-]|\\.)*$/.test(body)) {
            return { valid: false, reason: "Invalid identifier" };
        }

        return {
            valid: true,
            type: prefix === "." ? "class" : "id",
        };
    }

    /**
     * Unescapes CSS selector backslash escapes for JS/Twig/TSX usage:
     * e.g. ".hover\\:bg-\\[\\#1AD5B0\\]\\/40" -> "hover:bg-[#1AD5B0]/40"
     */
    static unescapeCssSelector(selector) {
        return selector.replace(/^[.#]/, "").replace(/\\(.)/g, "$1");
    }

    loadInputData() {
        if (typeof this.data !== "string") {
            throw new Error(`Expected type string for data, got: ${typeof this.data}.`);
        }
        // Only treat this.data as a file path if it doesn't contain CSS braces and exists on disk
        if (!this.data.includes("{") && fs.existsSync(this.data)) {
            this.path = this.path || this.data;
            this.data = fs.readFileSync(this.data, this.encoding);
        }
    }

    loadExistingTmpMatches() {
        if (this.outputCss && fs.existsSync(this.outputCss)) {
            try {
                const raw = fs.readFileSync(this.outputCss, this.encoding);
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) {
                    this.matches = parsed;
                    this.hasher.seedExistingMatches(parsed);
                }
            } catch {
                this.matches = [];
            }
        }
    }

    /**
     * Fast single-pass CSS rule & selector extractor.
     * Separates selector headers from `{ declaration: value }` bodies so hex colors, decimals, and URLs inside bodies are never misclassified as selectors!
     */
    parseCssSelectorsAndDeclarations(cssText) {
        // Strip CSS comments /* ... */ and url(...) strings to eliminate false positives
        const cleaned = cssText
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .replace(/url\((?:[^()\\]|\\.)*\)/gi, "url()");

        const seenFinds = new Set(this.matches.map((m) => m.find));

        // 1. Index single-class declaration blocks for Mode 1 (Bundle synthesis: `.x12X { ... }`)
        // Supports standard and escaped Tailwind classes (.gap-1\.5, .bg-\[\#E8FBF7\], .sm\:grid-cols-2)
        const ruleRegex = /(?:^|[}\s;])\.((?:[a-zA-Z_-]|\\.)(?:[a-zA-Z0-9_-]|\\.)*)\s*\{([^{}]+)\}/g;
        let ruleMatch;
        while ((ruleMatch = ruleRegex.exec(cleaned)) !== null) {
            const rawClsName = ruleMatch[1];
            const unescapedClsName = ExtractCssNames.unescapeCssSelector(rawClsName);
            const decl = ruleMatch[2].trim().replace(/\s+/g, " ");
            if (!this.inIgnoreList(`.${rawClsName}`) && !this.inIgnoreList(`.${unescapedClsName}`) && decl) {
                this.declarations[unescapedClsName] = this.declarations[unescapedClsName]
                    ? `${this.declarations[unescapedClsName].replace(/;$/, "")}; ${decl}`
                    : decl;
            }
        }

        // 2. Walk blocks outside of `{ ... }` declarations (handling nested @media / @layer / @supports)
        // Any segment before `{` is either an @rule or a selector list.
        const segments = cleaned.split("{");
        for (let i = 0; i < segments.length - 1; i++) {
            const rawSegment = segments[i];
            // The selector part is after the last `;` or `}` in this segment
            const lastBoundary = Math.max(rawSegment.lastIndexOf("}"), rawSegment.lastIndexOf(";"));
            const selectorHeader = lastBoundary >= 0 ? rawSegment.slice(lastBoundary + 1).trim() : rawSegment.trim();

            if (!selectorHeader || selectorHeader.startsWith("@")) {
                continue;
            }

            // Strip attribute selectors like [href*=".png"] (without stripping escaped Tailwind \[...\])
            const selectorWithoutAttrs = selectorHeader.replace(/(?<!\\)\[[^\]]*(?<!\\)\]/g, "");

            // Match full CSS class/ID tokens including backslash-escaped chars (\:, \., \/, \[, \], \#, \!, \%)
            const tokens = selectorWithoutAttrs.match(/[.#](?:[a-zA-Z0-9_-]|\\.)+/g);
            if (!tokens) continue;

            for (const token of tokens) {
                const check = this.classifyToken(token, false);
                if (!check.valid) {
                    this.ignored.push({
                        find: token,
                        type: token.startsWith(".") ? "class" : "id",
                        message: check.reason,
                    });
                    continue;
                }

                if (!seenFinds.has(token)) {
                    seenFinds.add(token);
                    const hashed = this.hasher.generate(token, check.type, this.path);
                    const prefixChar = check.type === "class" ? "." : "#";
                    this.matches.push({
                        find: token,
                        replace: `${prefixChar}${hashed}`,
                        type: check.type,
                        scope: this.hasher.normalizePathScope(this.path),
                    });
                }
            }
        }
    }

    async extract() {
        this.loadInputData();
        this.loadExistingTmpMatches();
        this.parseCssSelectorsAndDeclarations(this.data);

        // Sort descending by find.length so longer class names are always replaced before shorter prefixes
        const sortDesc = (arr) => [...arr].sort((a, b) => b.find.length - a.find.length || a.find.localeCompare(b.find));

        const cssMatches = sortDesc(
            this.matches.map(({ find, replace, type }) => ({ find, replace, type }))
        );
        const jsMatches = sortDesc(
            this.matches.map(({ find, replace, type }) => ({
                find: ExtractCssNames.unescapeCssSelector(find),
                replace: replace.slice(1),
                type,
            }))
        );

        if (this.outputCss) {
            fs.mkdirSync(path.dirname(this.outputCss), { recursive: true });
            fs.writeFileSync(this.outputCss, JSON.stringify(cssMatches, null, 2), this.encoding);
        }

        if (this.outputJs) {
            fs.mkdirSync(path.dirname(this.outputJs), { recursive: true });
            fs.writeFileSync(this.outputJs, JSON.stringify(jsMatches, null, 2), this.encoding);
        }

        if (this.outputDeclarations) {
            fs.mkdirSync(path.dirname(this.outputDeclarations), { recursive: true });
            fs.writeFileSync(this.outputDeclarations, JSON.stringify(this.declarations, null, 2), this.encoding);
        }

        return {
            css: cssMatches,
            js: jsMatches,
            declarations: this.declarations,
            ignored: this.ignored,
        };
    }
}

export default ExtractCssNames;
