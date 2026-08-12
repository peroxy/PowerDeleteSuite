# Power Delete Suite

This fork runs Power Delete Suite from the signed-in user's old Reddit overview page. It can export, edit, and delete comments and submissions with filters for subreddit, score, date, gilding, saved items, and moderator-distinguished items.

The current build is hardened against runtime supply-chain changes:

- The form and stylesheet are embedded in `powerdeletesuite.js`.
- The update prompt, remote Reddit wiki form, and third-party GitHub stylesheet lookups are removed.
- The bookmarklet and userscript fetch only `peroxy/PowerDeleteSuite` and verify the main script's SHA-256 digest before executing it.
- Updates are not automatic. A reviewed script update requires replacing the expected SHA-256 digest in the loader.

The current `powerdeletesuite.js` SHA-256 digest is:

```text
cdb1cc3acbd323e605ae9f147dbc0772a746a6a57b1caec9558abe42e98c1abf
```

Reddit API requests are globally spaced at least 10 seconds apart. The interval increases when Reddit's rate-limit headers require it. HTTP 429 responses honor `Retry-After` or `X-Ratelimit-Reset`, slow subsequent requests, and retry automatically up to three times.

Other edit, delete, and listing failures do not prompt or loop. They are skipped, collected in `window.pd_lastIssues`, printed in the browser console, and displayed when processing finishes.

## Bookmark installation

1. Open [`bookmarklet.js`](bookmarklet.js) and copy its complete contents.
2. Open Firefox's bookmark manager.
3. Add a bookmark and paste the copied code into its URL field.
4. Open `https://old.reddit.com/user/me/overview` while signed in.
5. Click the bookmark and review every option before starting.

The process is destructive and cannot be reversed. Keep the local export option enabled unless you have another backup.

## Userscript installation

Install [`powerdeletesuite.user.js`](powerdeletesuite.user.js) in a userscript manager. It adds a `PDS` link to supported old Reddit overview pages and applies the same SHA-256 verification as the bookmarklet.

## Verification

The regression suite uses Node's built-in test runner:

```sh
node --check powerdeletesuite.js
node --test test/hardening.test.js
```

This project is forked from [j0be/PowerDeleteSuite](https://github.com/j0be/PowerDeleteSuite).
