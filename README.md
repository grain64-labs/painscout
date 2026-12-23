# painscout

Pull what users complain about for any software product from Hacker News comments and GitHub issues, every item with its source link and no author data.

Want this already structured, grouped into pain points, requests and switching reasons, with every item linked to its source? Browse the full database at https://grain64.com/friction/.

## Quick start

```
node painscout.mjs "Zendesk" --format md
node painscout.mjs "Grafana" --repo grafana/grafana --max 20
node painscout.mjs "Linear" --context jira,ticket,tracker,linear.app
node painscout.mjs "Notion" > notion.json
```

The name must appear as a whole word. Typed with a capital (`"Linear"`), it must be capitalised in the comment too, so "linear algebra" does not count; typed in lowercase (`"zendesk"`), any case matches. When the name is also an ordinary word, add `--context` with words from the product's field: a comment then needs at least one of them. Specific words (a competitor, the product's domain) narrow better than general ones. `--context` filters Hacker News comments; `--repo` issues already come from the product's own repository.

Node 18+, no dependencies. `npm test` runs the tests, offline. Pass `--token <github token>` for a higher GitHub rate limit.

Output is JSON (`source`, `url`, `date`, `text`) or a Markdown list. One thread never contributes more than three comments, so a single argument cannot dominate.

Apache-2.0.
