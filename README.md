# painscout

Pull what users complain about for any software product from Hacker News comments and GitHub issues, every item with its source link and no author data.

## Quick start

```
node painscout.mjs "Zendesk" --format md
node painscout.mjs "Grafana" --repo grafana/grafana --max 20
node painscout.mjs "Notion" > notion.json
```

Node 18+, no dependencies. Pass `--token <github token>` for a higher GitHub rate limit.

Output is JSON (`source`, `url`, `date`, `text`) or a Markdown list. One thread never contributes more than three comments, so a single argument cannot dominate.

Want this already structured, grouped into pain points, requests and switching reasons, with every item linked to its source? See the full database at https://friction.grain64.com.

Apache-2.0.
