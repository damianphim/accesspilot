const esbuild = require('esbuild');
const fs = require('node:fs');
const path = require('node:path');

function writeNotices(builds) {
    if (!production) { return; }
    const packages = new Set();
    for (const build of builds) {
        for (const file of Object.keys(build.metafile.inputs)) {
            if (!file.startsWith('node_modules/')) { continue; }
            let dir = path.dirname(file);
            while (dir !== '.' && !fs.existsSync(path.join(dir,'package.json'))) {
                dir = path.dirname(dir);
            }
            packages.add(dir);
        }
    }
    const notices = [];
    for (const dir of [...packages].sort()) {
        for (const file of fs.readdirSync(dir).filter(name => /^(license|licence|notice)(-|\.|$)/i.test(name))) {
            notices.push(dir + '/' + file + '\n' + fs.readFileSync(path.join(dir,file),'utf8'));
        }
    }
    fs.writeFileSync('dist/THIRD-PARTY-NOTICES.txt', notices.join('\n\n'));
}

// No scripts or resources are enabled in the audited DOM. jsdom's synchronous
// XHR worker is unreachable and its require.resolve breaks single-file builds.
const staticDom = {
    name: 'static-dom',
    setup(build) {
        build.onLoad({ filter: /XMLHttpRequest-impl\.js$/ }, async ({ path }) => {
            const source = await require('node:fs/promises').readFile(path, 'utf8');
            return {
                contents: source.replace(/const syncWorkerFile = .*?;/, 'const syncWorkerFile = null;'),
            };
        });
    },
};
const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');
async function build(entryPoints, platform, external) {
    const options = {
        entryPoints,
        platform,
        external,
        bundle: true,
        metafile: production,
        outdir: 'dist',
        plugins: [staticDom],
        minify: production,
        sourcemap: !production,
        logLevel: 'info',
    };
    if (watch) {
        const context = await esbuild.context(options);
        await context.watch();
    } else {
        return esbuild.build(options);
    }
}
Promise.all([
    build(['src/extension.ts', 'src/worker.ts', 'src/core/browser.ts'], 'node', ['vscode']),
    build(['src/ui/report.tsx'], 'browser', []),
]).then(writeNotices).catch(error => {
    console.error(error);
    process.exit(1);
});
