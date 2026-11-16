# @envello/mcp

An MCP server for [Envello](https://envello.dev). It lets AI agents send transactional email, list your sending domains and check delivery status.

It runs over stdio. Your client starts it with `npx`. Nothing to host.

## Start with a test key

Create an API key in the Envello dashboard. Use an `env_test_` key first. Test, development and staging keys accept sends and report "sent", but nothing reaches a real mailbox. Switch to an `env_live_` key when you are ready for real delivery.

Every tool result includes the key mode, so the agent and you can see which one is active.

## Install

You need Node 22 or newer.

### Claude Desktop

Add this to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "envello": {
      "command": "npx",
      "args": ["-y", "@envello/mcp"],
      "env": {
        "ENVELLO_API_KEY": "env_test_..."
      }
    }
  }
}
```

### Claude Code

```sh
claude mcp add envello -e ENVELLO_API_KEY=env_test_... -- npx -y @envello/mcp
```

### Cursor

Add this to `.cursor/mcp.json` in your project, or to `~/.cursor/mcp.json` for all projects:

```json
{
  "mcpServers": {
    "envello": {
      "command": "npx",
      "args": ["-y", "@envello/mcp"],
      "env": {
        "ENVELLO_API_KEY": "env_test_..."
      }
    }
  }
}
```

## Tools

| Tool | What it does |
| --- | --- |
| `send_email` | Sends one transactional email. The `from` address must be on a verified domain. Takes `to` (up to 50), `cc`, `bcc`, `reply_to`, `subject`, `html`, `text` and an optional `idempotency_key`. |
| `list_domains` | Lists your sending domains, their verification status and DNS records. Needs a full-access key. |
| `get_email` | Returns the status of an email by id. |

Pass a stable `idempotency_key` when retrying a send. The same key means the email goes out once.

Envello is for transactional mail only. No bulk or marketing sends.

## Configuration

| Variable | Required | Default |
| --- | --- | --- |
| `ENVELLO_API_KEY` | Yes | none |
| `ENVELLO_BASE_URL` | No | `https://api.envello.dev` |
| `ENVELLO_ALLOWED_FROM` | No | unset (any `from`) |
| `ENVELLO_ALLOWED_RECIPIENTS` | No | unset (any recipient) |

The server exits with an error on stderr if `ENVELLO_API_KEY` is missing, if a variable below is malformed, or if `ENVELLO_BASE_URL` is not https. Plain http is only accepted for `localhost`, `127.0.0.1` and `[::1]`, because every request carries your API key. The key is never logged.

### Lock down what the agent can send

An agent reads untrusted text: web pages, emails, tickets. A prompt injection in any of it can ask the agent to send mail. With a live key, that mail goes out from your verified domain. Two things limit the damage.

**Use a sending-only key.** Create the key with `sending_access` in the dashboard, not full access. It can send and look up an email by id (`send_email`, `get_email`) and nothing else on the account. `list_domains` then returns an error, which is expected.

**Set allowlists.** Both take a comma-separated list. Each entry is an exact address (`alerts@yourdomain.com`) or a whole domain (`@yourdomain.com`). Matching ignores case. A domain entry covers that domain only, not its subdomains: `@yourdomain.com` does not match `a@mail.yourdomain.com`.

- `ENVELLO_ALLOWED_FROM` checks `from`.
- `ENVELLO_ALLOWED_RECIPIENTS` checks every `to`, `cc` and `bcc` address.
- `reply_to`, once either list is set, must be on one of them.

`Name <address>` is accepted. Anything that could hide a second address (commas, extra angle brackets, an `@` in the display name) is refused. A refused send returns a tool error and never reaches the API. Unset means no restriction.

```json
"env": {
  "ENVELLO_API_KEY": "env_live_...",
  "ENVELLO_ALLOWED_FROM": "alerts@yourdomain.com",
  "ENVELLO_ALLOWED_RECIPIENTS": "@yourdomain.com,oncall@partner.example"
}
```

## Errors

API errors come back as tool errors with the HTTP status and the API's error code and message. On `429` the result includes the `Retry-After` value when the API sends one.

## License

MIT
