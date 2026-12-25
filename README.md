# poisonpath

**Watch one bad message travel through your n8n workflow.**

Anyone can email your inbox or call your webhook. If an AI node reads that text, the sender can try to give it orders. poisonpath draws the route from the message, through the AI, to your database, your email account or your server.

![A poisoned email moves through a support workflow and reaches the database](docs/demo.gif)

## Use it

**In the browser.** Download this repository and open `index.html`. In n8n, press Ctrl+A and Ctrl+C on the canvas, then paste. The page cannot send your workflow anywhere, because its security policy blocks every connection.

**On the command line.** You need Node.js 20 or newer.

```bash
npx github:anasbalochh/poisonpath my-workflow.json
```

```text
CRITICAL New email -> Clean up text -> Support agent -> Look up order
         Look up order runs a database query. Way in: anyone who can email this inbox.
         Fix: Write the query yourself and pass values as query parameters. [...]
```

**In CI.** The command exits with 1 when it finds a high or critical route. Use `--fail-on critical` to change that, and `--json` for data.

**In GitHub's Security tab.** `--sarif` writes the results in the format that GitHub code scanning reads, so each route shows up as an alert on the line of the node that acts. Code scanning is free for public repositories.

```yaml
name: poisonpath
on: [push]
permissions:
  contents: read
  security-events: write
jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: npx --yes github:anasbalochh/poisonpath workflows --sarif --fail-on none > poisonpath.sarif
      - uses: github/codeql-action/upload-sarif@v4
        with:
          sarif_file: poisonpath.sarif
```

Change `workflows` to the folder that holds your exported files.

## How it decides

poisonpath reads the exported file. It does not run the workflow or ask an AI. It reports a route when all three are true:

1. **Outside text comes in**, through a webhook, form, chat, inbox, feed or loaded web page.
2. **An AI node reads it.**
3. **Something acts afterwards**, on a normal wire or as a tool the agent can call.

| Level | What the last node does |
|---|---|
| Critical | Runs commands, moves money, deletes data, or runs a query the AI can write |
| High | Writes to a database, calls another system, or messages someone else |
| Medium | Replies to the sender, changes records in an app, or starts something the file does not show |

Each of these lowers a route by one level: a limited way in (a login, a private chat, or a page the workflow loads), a guardrail node, or a tool whose values the AI cannot choose.

A "Send and wait for response" step ends the route, because a person decides. poisonpath does not check that a "no" really stops your workflow, so test that yourself.

## What it can miss

- Code nodes, sub-workflows and MCP servers. It cannot see inside them.
- Text that was stored earlier, such as a poisoned document in a vector database.
- Private data that an agent can read and then repeat in a reply.
- Community nodes and apps it does not know.

No route found is a good sign, not a guarantee.

## Work on it

There are no dependencies. Run `npm test`. The rules are in [`src/analyzer.js`](src/analyzer.js). After you change a file in `examples`, run `npm run examples`. If poisonpath gets a workflow wrong, open an issue with a small example, and remove your keys and names first.

MIT licence. Made by [Muhammad Anas](https://github.com/anasbalochh). Not affiliated with n8n.
