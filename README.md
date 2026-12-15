# Foxside for Codex

Foxside lets a Codex agent work with tabs in your existing Firefox profile. Ask it to find a page, compare tabs, follow links or fill in a form. You can keep using other tabs while the agent works. The sidebar lets you review access requests, see active permissions and pause the agent.

**0.3.2 · Experimental · English · Linux desktop only**

Foxside is an independent project. It is unaffiliated with Mozilla and OpenAI. [MIT license](LICENSE) · [Privacy policy](PRIVACY.md) · [Report an issue](https://github.com/Viktor100500/foxside/issues)

## Install

Use Firefox 140 or later from Flatpak (`org.mozilla.firefox`), Python 3.11+, systemd user services, xdg-user-dirs and [Codex CLI](https://developers.openai.com/codex/cli/) on your PATH. Git is needed to clone the repository. Conversations require a Codex account or model provider access and may incur charges.

Open Firefox at least once. Review [how Foxside handles data](PRIVACY.md) and the installer. Run the following as your regular desktop user without sudo. If Codex needs authentication, run `codex login`.

```sh
git clone https://github.com/Viktor100500/foxside.git
cd foxside
codex login status
python3 setup.py
```

1. The installer registers the `firefox_local` MCP server and the `firefox-agent` skill. It places the companion in `~/.local/share/foxside-codex` and registers a Native Messaging host with Firefox Flatpak under `~/.var/app/org.mozilla.firefox`. The `foxside-codex.socket` user unit starts the service on demand.
2. If you already have a signed copy, reload it. To test an unsigned build, enter `about:debugging#/runtime/this-firefox` in Firefox. Choose **Load Temporary Add-on…** and select `Foxside/Foxside-Firefox.zip` in your Downloads folder. Repeat after each Firefox restart. Permanent installation in standard Firefox requires [Mozilla signing](https://extensionworkshop.com/documentation/publish/signing-and-distribution-overview/).
3. Start a new Codex chat. Restart Codex if the tool is missing. For updates, fetch the new source, run `python3 setup.py` again and reload the updated extension. Save any sidebar drafts first.

## Give the agent a task

> In Firefox, find my two open train timetable tabs and compare the departure times. Leave both tabs open.

Mention `$firefox-agent` or `firefox_local` if Codex needs help choosing the tool. You can work entirely from a Codex conversation. The sidebar chat is optional.

### Sidebar targeting

The sidebar shows the title and number of its active tab. Each message targets that tab, any pages you attach with **@ Tabs**, and tabs the agent opens for that message. Other tab IDs are rejected before a permission prompt appears. A resumed chat uses the tab you send from. If you switch away, a request stays with its target and appears in that tab's sidebar or a separate Firefox window. Check the tab number, title and URL before allowing it. Browser-wide requests can appear in a separate window.

The desktop MCP tool still supports discovery across your Firefox profile with your permission. Update both the extension and the local companion together.

- Review requests within 45 seconds in the sidebar or a separate Firefox window. Sharing the tab list exposes titles and URLs. Allow this once or for 30 minutes.
- Approve individual actions, allow reading a site for the session or grant control for 30 minutes. To grant control in advance, visit the site, press **Ctrl+Shift+Period** and choose **Allow control for 30 minutes**.
- Control covers every tab with the same scheme, host and port. All local Foxside clients under your operating system account can use the grant, even with the sidebar closed. They can read, click, navigate, enter data and submit forms. Check the origin carefully. Actions may be irreversible.
- A link can take the agent to a new site. Reading that site requires permission. Screenshots, history searches, closing tabs and file transfers require separate approval. Codex may also ask for tool approval.
- Choose **Pause** to revoke temporary access, cancel pending requests and stop sidebar conversations. Completed actions and information already sent remain in effect.

## Forms and protected pages

On ordinary sites, ask the agent to fill the form, check it and wait for your review. The `fill_form` action accepts up to 20 fields and 24,000 characters in total. It checks references from the latest snapshot, field types, length constraints and available options before entering values. It reports verified fields and leaves submission to a separate action. A page can save values immediately or change mid-edit. Inspect any partial update before retrying.

Firefox [restricts extension access](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Content_scripts#restricted_domains) on domains including addons.mozilla.org. Foxside hides the control button for protected pages. If access fails after a grant, Foxside revokes control for that origin. Use **Check again** after changing available site permissions.

When the field values are already known, ask Codex to use `prepare_fields`. Approve the request and open Foxside on the target tab. Review each value and drag its label into the corresponding field or choose **Copy** and paste. Drafts expire after 15 minutes. You complete and submit the form yourself. This workflow requires no site API key.

You can also choose **Import draft fields…** on the target tab and select a local JSON file. Foxside checks the exact origin (scheme, host and port) and the selected tab before displaying the draft. Only import files you trust. A draft for an example site looks like this

```json
{"origin":"https://example.org","fields":[{"label":"Name","text":"Example"}]}
```

The file stays on your computer. You can discard the displayed values at any time.

## Other features

- Open, activate, group and close tabs. Navigate through a tab's history and work in background tabs.
- Inspect page text, controls, frames and screenshots. Scroll, hover, click, type, drag and select options.
- Read available captions and seek within videos. Some sites require you to open a transcript first.
- In **Access**, optionally enable bookmarks, history, tab groups and downloads. For uploads, select a file up to 8 MB in the sidebar.
- Start a chat per tab. Use **@ Tabs** to attach up to six pages. Each attachment can include the title, URL, 24,000 characters of page text and 8,000 characters of selected text. **Open in Codex** uses the system handler for `codex://threads/` and depends on your Codex app and profile.

## Privacy and limits

Firefox requires broad host permission for background screenshots. Foxside restricts page interactions to HTTP and HTTPS and excludes private windows. Embedded content from other sites can appear in text and screenshots. Avoid sharing passwords, verification codes and sensitive data. Custom fields can conceal the type of information they accept.

The local companion uses Unix sockets. Codex may send shared content to your model provider and retain session history. Clearing the sidebar leaves that history intact. See the [privacy policy](PRIVACY.md) for details.

Foxside works with one active Firefox profile. It has no native @Firefox mention in the Codex app, shared Chrome permission store, ChatGPT chat import or memory sync. Sites may reject synthetic input. Browser dialogs and some media players require manual interaction. Use an interactive Codex chat when possible. Noninteractive `codex exec` calls, including sidebar chat actions, may fail when Codex requires tool approval.

## Availability after restarting Firefox

A Mozilla-signed installation stays installed between sessions. A temporary ZIP must be loaded again after a browser restart. Firefox connects to the socket-activated companion when the extension starts. The extension retries a lost connection every 10 seconds.

For a Firefox task, the desktop agent can use `{"action":"start"}` when disconnected. The companion starts Firefox Flatpak if it is closed and checks for the extension for up to 15 seconds. A status check alone never launches Firefox. Startup leaves pause and permission choices intact. Previous page operations are never replayed.

## Check the connection

```sh
printf '%s\n' '{"action":"status"}' | python3 -I "$HOME/.local/share/foxside-codex/mcp.py" --call
```

Look for `"connected": true`. The `sharedTabs` list shows sites with active control grants and can be empty. To inspect a permitted tab, replace the JSON above with `{"action":"snapshot","tab":123}`, using its numeric tab ID.

If the connection fails, check `codex mcp get firefox_local`, `codex login status` and `systemctl --user status foxside-codex.socket`. The service can be inactive until Firefox connects.

## Build and test

```sh
python3 setup.py --build
python3 -B -m unittest discover -s tests
node tests/access.test.js
```

The first command builds a reproducible unsigned `Foxside-Firefox.zip` in the current directory from the files in `extension/`. It needs only the Python standard library and performs no installation. Node.js runs the JavaScript tests. Mozilla's addons-linter may warn about the data declaration on Android 140. Foxside supports desktop Firefox Flatpak on Linux only.

## Uninstall

Remove Foxside from Firefox and run `python3 setup.py --remove` from the source directory. This removes the companion, user service, MCP registration and unchanged copies of the skill and generated ZIP. Source files and Codex history remain on your computer.
