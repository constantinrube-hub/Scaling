# Scaling

A scale-based drinking game. The whole app is one file: `index.html`.

## How changes go live

1. Each change is made on a branch and opened as a pull request.
2. GitHub runs `npm test` and uploads a preview to `https://pr-<number>.scaling-2dl.pages.dev`.
3. Merging into `main` runs the tests again and deploys to https://scaling-2dl.pages.dev.

To undo a release, revert its pull request and merge the revert.

Previews use the live database, so test them with a separate passphrase.

## Setup

The deployment needs two repository secrets: `CLOUDFLARE_API_TOKEN` (permission "Cloudflare Pages: Edit") and `CLOUDFLARE_ACCOUNT_ID`.

## Tests

`npm ci && npm test` starts the real app offline with 40 anonymised games. It checks syntax, the storage round trip, game results, the built-in release checks and every tab.

After an intended scoring change, run `npm test -- --update` and review the changes in `tests/fixtures/expected.json`.
