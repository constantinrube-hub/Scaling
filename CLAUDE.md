# Working on Scaling

- Never push to `main`: merging deploys to production. Open a pull request and leave the merge to Constantin.
- Run `npm test` before pushing.
- Never commit real game data, player names, passphrases or keys. Fixtures must stay anonymised.
- `index.html` uses CRLF line endings. Keep them, so diffs stay small.
- The storage round trip must stay byte-identical for every game.
- Do not run `npm test -- --update` unless the scoring change is intended; explain it in the pull request.
- The Cloudflare Worker and its D1 database are not deployed from this repository.
