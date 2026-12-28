# AccessPilot

AccessPilot checks HTML, JSX and TSX for accessibility issues inside desktop VS Code. It runs axe-core locally against a static DOM, marks the affected opening tags in Problems, and shows inline hints while you edit.

## Try it

1. Install the VSIX from **Extensions → … → Install from VSIX…** in VS Code 1.90 or later.
2. Open [the sample page](test-files/test-accessibility.html) in the editor.
3. Run **AccessPilot: Audit Current File** from the Command Palette. Expand a rule, filter by severity or search for `image-alt`. Select a line number to jump to the tag.
4. Use **Quick fix** in the report or the editor lightbulb to read guidance. For a purely decorative image, choose **Mark image as decorative** to add `alt=""`. For a meaningful image, describe what the image communicates in context. Findings refresh after edits.

**Check Accessibility** updates Problems. **Show Accessibility Report** opens the side panel for the current file. **Report False Positive** offers to ignore a rule across the workspace (or user settings with no workspace open). Remove its ID from `accesspilot.ignoredRules` to restore it.

## Audit a running app

Start your development server, then run **AccessPilot: Audit Rendered Page** in a trusted workspace. Enter the address of your local app, such as `http://localhost:3000/settings`. Chrome must be installed on the extension host. Set `accesspilot.browserPath` in user settings to an absolute Chrome or Chromium executable path if detection fails.

AccessPilot opens a fresh headless browser profile at 1280 × 900. It runs page scripts, waits briefly for network activity to settle, then checks the rendered DOM with axe-core. The page can load external resources. The starting URL must use localhost, 127.0.0.1 or [::1], and top-level redirects to other origins are blocked. The audit closes the browser when finished or canceled.

The report shows DOM selectors and HTML snippets. Use these to locate the responsible component in your project. Search by selector or filter by severity. The rendered report is a snapshot. Run the command again after changes. Your regular browser's login state and interactions are separate.

## Report keyboard access

Tab through the search field and severity filter to a rule. Press Enter or Space to expand it. Tab to the guidance links, then to the line number and quick fix in source reports. The report announces result counts and returns focus to the heading when an update removes the focused action. Clear filters restores all findings and focuses search.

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

## Source audit coverage

The audit uses jsdom with page scripts and external resource loading disabled. JSX analysis includes native tags in conditional branches. Custom components and unknown spread props can supply names at runtime, so the scanner skips uncertain name checks. Run a rendered audit to check the resulting DOM. Incomplete JSX can produce a parse error until the next edit. Findings point to source tags. Supplemental checks flag possible semantic landmarks, vague links, missing table headers and estimated contrast for explicit opaque color pairs. Check rendered pages in a browser for layout, loaded styles, dynamic content, keyboard interaction and assistive technology behavior. A clean report alone cannot establish WCAG conformance.

AI edits require one opening tag with the same element name, original behavior and unchanged expressions. Only literal accessibility attributes can be added or revised. If validation fails, use the guidance to edit the code manually.

## Development

Use Node.js 22.14+ and npm. Run `npm ci`, then open the project in VS Code and press F5. The launch task builds the extension, worker and React report.

- `npm test` type-checks, lints, builds and tests the audit worker, webview and mocked AI requests.
- `npm run watch` rebuilds during development.
- `npm run vsix` builds an installable extension.
- To run the editor integration test, use a separate VS Code instance with `code --user-data-dir=/tmp/accesspilot-test --extensionDevelopmentPath="$PWD" --extensionTestsPath="$PWD/tests/host.cjs"` after building.

- `npm run test:browser` checks scripted markup, CSS contrast, keyboard actions and the Chromium accessibility tree. Set `ACCESSPILOT_CHROME` to a Chromium executable to override Chrome detection. The extension host test also exercises the rendered command if this variable is set.
- `npm run test:openai` makes one paid request using `OPENAI_API_KEY` and a synthetic image tag. The regular suite uses simulated responses and a virtual screen reader.

## License

MIT
