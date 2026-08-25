# hookreplay-cli

Replay signed webhook payloads against a local endpoint without waiting for the sender.

## Problem

Webhook integrations fail in boring ways: retries, signature drift, and payloads that only exist in logs. This tool reads JSONL events and posts each one with a fresh HMAC-SHA256 header.

## Behavior

- Reads one JSON object per line from the events file.
- Uses `body`, `payload`, or the whole event as the signed body.
- Signs the canonical body with `HMAC-SHA256` and sends `x-hook-signature: sha256=<hex>`.
- Sends events in file order with an optional delay.
- Stops on the first non-2xx response.
- `--dry-run` prints id, signature, and body without network calls.

## Usage

```sh
HOOK_SECRET=dev-secret node --experimental-strip-types src/hookreplay.ts events.jsonl \
  --url http://127.0.0.1:8080/webhook \
  --secret-env HOOK_SECRET \
  --delay 250
```

Dry run:

```sh
HOOK_SECRET=dev-secret node --experimental-strip-types src/hookreplay.ts events.jsonl \
  --secret-env HOOK_SECRET --dry-run
```

## Caveats

- The canonical body is stable JSON: object keys are sorted recursively.
- Header names from the event are lowercased before sending.
- Timeout defaults to 5000 ms; use `--timeout` to change it.
- No retries are attempted. Re-run the file or trim it first.

## Tests

```sh
npm test
```
