# AccessPilot

AccessPilot checks HTML, JSX and TSX for accessibility issues inside desktop VS Code. It runs axe-core locally against a static DOM, marks the affected opening tags in Problems, and shows inline hints while you edit.

## Try it

1. Install the VSIX from **Extensions → … → Install from VSIX…** in VS Code 1.90 or later.
2. Open [the sample page](test-files/test-accessibility.html) in the editor.
3. Run **AccessPilot: Audit Current File** from the Command Palette. Expand a rule, filter by severity or search for `image-alt`. Select a line number to jump to the tag.
4. Use **Quick fix** in the report or the editor lightbulb to read guidance. For a purely decorative image, choose **Mark image as decorative** to add `alt=""`. For a meaningful image, describe what the image communicates in context. Findings refresh after edits.

**Check Accessibility** updates Problems. **Show Accessibility Report** opens the side panel for the current file. **Report False Positive** offers to ignore a rule across the workspace (or user settings with no workspace open). Remove its ID from `accesspilot.ignoredRules` to restore it.

## Optional AI suggestions

Enable `accesspilot.useAI` in user settings and run **AccessPilot: Set OpenAI API Key**. The extension stores the key in VS Code SecretStorage. Submit an empty value to remove it. In a trusted workspace, choose **Ask OpenAI** from a quick fix. Review the opening tag before sending it and review the suggested replacement before applying it. Requests include the tag (up to 4,000 characters), language, rule ID and rule description. API usage may incur charges. Scanning works offline.

## Settings

| Setting | Default | Purpose |
| --- | --- | --- |
| `accesspilot.wcagLevel` | `AA` | Include cumulative A, AA or AAA axe rules plus best practices. |
| `accesspilot.inlineHints` | `true` | Display findings after the affected line. |
| `accesspilot.hintStyle` | `light` | Choose subdued (`light`) or normal (`dark`) theme text. |
| `accesspilot.checkOnSave` | `true` | Immediately audit on save. Edits trigger a separate delayed audit. |
| `accesspilot.ignoredRules` | `[]` | Skip listed rule IDs, such as `["region"]`. |
| `accesspilot.severityLevels` | `{}` | Override by rule ID or category, e.g. `{"image-alt":"warning","headingOrder":"info"}`. Values are `error`, `warning`, or `info`. |
| `accesspilot.useAI` | `false` | Enable on-demand OpenAI suggestions. |

## Coverage

The audit uses jsdom with page scripts and external resource loading disabled. JSX analysis approximates expressions and component output. Incomplete JSX can produce a parse error until the next edit. Findings point to source tags. Supplemental checks flag possible semantic landmarks, vague links, missing table headers and estimated contrast for explicit opaque color pairs. Check rendered pages in a browser for layout, loaded styles, dynamic content, keyboard interaction and assistive technology behavior. A clean report alone cannot establish WCAG conformance.

## Development

Use Node.js 22.14+ and npm. Run `npm ci`, then open the project in VS Code and press F5. The launch task builds the extension, worker and React report.

- `npm test` type-checks, lints, builds and tests the audit worker, webview and mocked AI requests.
- `npm run watch` rebuilds during development.
- `npm run vsix` builds an installable extension.
- To run the editor integration test, use a separate VS Code instance with `code --user-data-dir=/tmp/accesspilot-test --extensionDevelopmentPath="$PWD" --extensionTestsPath="$PWD/tests/host.cjs"` after building.

## License

MIT
