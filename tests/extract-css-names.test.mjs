import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { ExtractCssNames, ClassNameHasher } from "../lib/index.mjs";

test("ExtractCssNames v2: extracts classes and IDs, ignores hex colors, units, urls, and whitelist", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "extract-css-test-"));
    const outputCss = path.join(tmpDir, "out-css.json");
    const outputJs = path.join(tmpDir, "out-js.json");
    const outputDeclarations = path.join(tmpDir, "out-decl.json");

    const sampleCss = `
        /* Comment with .fake-class */
        .bg-red { background-color: #ef4444; transition: all .25s ease; }
        .text-100 { color: #f3f4f6; font-size: 0.875rem; margin: .5em; }
        .font-bold, #main-header { font-weight: 700; background-image: url("/images/hero.png"); }
        .ContainerCompact { display: flex; }
        @media (min-width: 768px) {
            .md-flex { display: flex; }
        }
    `;

    const result = await new ExtractCssNames({
        path: "public/css/app.css",
        data: sampleCss,
        outputCss,
        outputJs,
        outputDeclarations,
        ignore: [".ContainerCompact"],
    });

    const extractedJsNames = result.js.map((m) => m.find);
    assert.ok(extractedJsNames.includes("bg-red"));
    assert.ok(extractedJsNames.includes("text-100"));
    assert.ok(extractedJsNames.includes("font-bold"));
    assert.ok(extractedJsNames.includes("main-header"));
    assert.ok(extractedJsNames.includes("md-flex"));

    // Must NOT include whitelisted, hex colors, units, or file extensions
    assert.ok(!extractedJsNames.includes("ContainerCompact"));
    assert.ok(!extractedJsNames.includes("ef4444"));
    assert.ok(!extractedJsNames.includes("25s"));
    assert.ok(!extractedJsNames.includes("5em"));
    assert.ok(!extractedJsNames.includes("png"));
    assert.ok(!extractedJsNames.includes("fake-class"));

    // Sequential short names: a1, a2, a3, a4, a5
    const replacements = result.js.map((m) => m.replace).sort();
    assert.deepEqual(replacements, ["a1", "a2", "a3", "a4", "a5"]);

    // Declarations indexed for bundle synthesis
    assert.ok(result.declarations["bg-red"].includes("background-color: #ef4444"));
    assert.ok(result.declarations["text-100"].includes("color: #f3f4f6"));

    fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("ClassNameHasher v2: Path-scoped prefix guarantees unique non-colliding hashes per file path", () => {
    const hasher = new ClassNameHasher({
        algorithm: "fnv1a_base62",
        globalPrefix: "x",
        pathPrefix: {
            enabled: true,
            scope: "file",
            length: 2,
            separator: "",
        },
        hashLength: 3,
        salt: "dietspremium-prod-v1",
    });

    const twigHash = hasher.generate("bg-red text-100 font-bold", "class", "templates/admin/dashboard.html.twig");
    const tsxHash = hasher.generate("bg-red text-100 font-bold", "class", "assets/frontend/Card.tsx");

    assert.notEqual(twigHash, tsxHash, "Same class chain in different file paths must have different path-scoped prefixes");
    assert.equal(twigHash, "xgG6og", "Must match PHP Composer ClassHasher output byte-for-byte");
    assert.equal(tsxHash, "xueawa", "Must match PHP Composer ClassHasher output byte-for-byte");
});
