// Opt-in smoke test. This sends only a synthetic fixture to the configured model.
const { buildSync } = require('esbuild');
const assert = require('node:assert/strict');
const { test } = require('node:test');

test('live suggestion for a synthetic image', async () => {
    assert.ok(process.env.OPENAI_API_KEY, 'Set OPENAI_API_KEY for the opt-in live test.');
    const bundle = buildSync({
        entryPoints: ['src/core/aiSuggestions.ts'],
        platform: 'node',
        bundle: true,
        write: false,
    });
    const mod = { exports: {} };
    new Function('module', bundle.outputFiles[0].text)(mod);
    const tag = '<img src="download.svg" aria-label="Download invoice">';
    const suggestion = await mod.exports.suggest(
        process.env.OPENAI_API_KEY,
        {
            code: 'image-alt',
            message: 'Provide alternative text matching the existing label',
        },
        tag,
        'html',
    );
    assert.ok(suggestion.reason.trim());
    assert.match(suggestion.replacement, /\salt=["'][^"']+["']/i);
});
