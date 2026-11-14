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

The server exits with an error on stderr if `ENVELLO_API_KEY` is missing. The key is never logged.

## Errors

API errors come back as tool errors with the HTTP status and the API's error code and message. On `429` the result includes the `Retry-After` value when the API sends one.

## License

MIT
